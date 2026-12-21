import { and, desc, eq, gte, lt } from 'drizzle-orm';
import { DateTime } from 'luxon';
import type { LLM } from '../../ai/provider/types.js';
import type { Clock } from '../../core/clock.js';
import { errorMessage, UserError } from '../../core/errors.js';
import { newId } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { TimeZone } from '../../core/time.js';
import { first, type Db } from '../../db/client.js';
import { commitments } from '../commitments/schema.js';
import type { GoalService } from '../goals/service.js';
import { habitLogs } from '../habits/schema.js';
import type { HabitService } from '../habits/service.js';
import type { ProjectService } from '../projects/service.js';
import { tasks } from '../tasks/schema.js';
import type { TaskService } from '../tasks/service.js';
import type { JobContext, Scheduler } from '../../runtime/jobs/scheduler.js';
import type { NotificationService } from '../../runtime/notifications/service.js';
import type { AutonomyService } from '../../security/autonomy.js';
import { reviews, type Retrospective, type ReviewPeriod, type ReviewStats } from './schema.js';

export type Review = typeof reviews.$inferSelect;
const label: Record<ReviewPeriod, string> = { week: 'Bilan de la semaine', month: 'Bilan du mois' };

/** Weekly and monthly reviews: measured facts, one optional AI analysis, and the owner's retrospective. */
export class ReviewService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
    private readonly llm: LLM,
    private readonly logger: Logger,
    private readonly services: { tasks: TaskService; habits: HabitService; goals: GoalService; projects: ProjectService },
    private readonly notifications: NotificationService,
    scheduler: Scheduler,
    private readonly autonomy: AutonomyService,
  ) {
    scheduler.register('review.weekly', (ctx) => this.onJob('week', ctx));
    scheduler.register('review.monthly', (ctx) => this.onJob('month', ctx));
  }

  /** Weekly review on Sunday 20:00 (current week); monthly review on the 1st at 09:00 (previous month). */
  async install(scheduler: Scheduler): Promise<void> {
    await scheduler.ensureRecurring({ type: 'review.weekly', dedupeKey: 'review.weekly', recurrence: { kind: 'weekly', weekdays: [7], hour: 20, minute: 0 } });
    await scheduler.ensureRecurring({ type: 'review.monthly', dedupeKey: 'review.monthly', recurrence: { kind: 'daily', hour: 9, minute: 0 } });
  }

  private async onJob(period: ReviewPeriod, ctx: JobContext): Promise<void> {
    if (ctx.lateByMs > 12 * 3_600_000 || !(await this.autonomy.initiativesActive())) return; // after a long downtime, /bilan remains available on demand
    const date = this.tz.localDate(ctx.scheduledFor);
    if (period === 'month' && !date.endsWith('-01')) return;
    const start = period === 'week' ? this.periodStart('week', date) : this.previousStart('month', date);
    const review = await this.generate(period, start);
    await this.notifications.enqueue({ dedupeKey: `review:${period}:${start}`, kind: 'proactive', content: review.content });
  }

  /** First local day of the period containing `date`. */
  periodStart(period: ReviewPeriod, date: string): string {
    const d = DateTime.fromISO(date, { zone: this.tz.zone });
    if (!d.isValid) throw new UserError(`Date invalide : ${date}`);
    return (period === 'week' ? d.startOf('week') : d.startOf('month')).toISODate() as string;
  }

  /** The previous period (the one that just ended) relative to `date`. */
  previousStart(period: ReviewPeriod, date: string): string {
    const start = DateTime.fromISO(this.periodStart(period, date), { zone: this.tz.zone });
    return (period === 'week' ? start.minus({ weeks: 1 }) : start.minus({ months: 1 })).toISODate() as string;
  }

  async stats(period: ReviewPeriod, start: string): Promise<ReviewStats> {
    const from = this.tz.atLocal(start, 0);
    const toLocal = DateTime.fromISO(start, { zone: this.tz.zone }).plus(period === 'week' ? { weeks: 1 } : { months: 1 });
    const to = toLocal.toJSDate();
    const [f, t] = [from.toISOString(), to.toISOString()];
    const endDate = toLocal.toISODate() as string;
    const inRange = (col: typeof tasks.doneAt | typeof tasks.createdAt | typeof commitments.doneAt) => and(gte(col, f), lt(col, t));
    const { habits, goals, projects } = this.services;
    const committed = await this.db.select().from(commitments).where(inRange(commitments.doneAt));
    const logs = await this.db.select().from(habitLogs).where(and(gte(habitLogs.date, start), lt(habitLogs.date, endDate)));
    const activeGoals = await goals.list();
    const allProjects = await projects.list(['active']);
    return {
      tasksDone: (await this.db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.status, 'done'), inRange(tasks.doneAt)))).length,
      tasksCreated: (await this.db.select({ id: tasks.id }).from(tasks).where(inRange(tasks.createdAt))).length,
      tasksOverdue: (await this.services.tasks.list({ dueBefore: to })).filter((x) => new Date(x.dueAt as string) < (to < this.clock.now() ? to : this.clock.now())).length,
      commitmentsKept: committed.filter((c) => c.status === 'done' && (!c.dueAt || (c.doneAt as string) <= c.dueAt)).length,
      commitmentsLate: committed.filter((c) => c.status === 'done' && c.dueAt && (c.doneAt as string) > c.dueAt).length,
      habits: (await habits.list()).map((h) => ({ title: h.title, logged: logs.filter((l) => l.habitId === h.id).length })),
      goals: await Promise.all(activeGoals.map(async (g) => ({ title: g.title, ...(await this.services.tasks.goalProgress(g.id)) }))),
      projectsActive: allProjects.filter((p) => p.lastActivityAt >= f && p.lastActivityAt < t).map((p) => p.title),
      projectsIdle: allProjects.filter((p) => p.lastActivityAt < f).map((p) => p.title),
    };
  }

  /** Builds (or rebuilds) the review of the period starting at `start`; the retrospective is kept. */
  async generate(period: ReviewPeriod, start: string, withAi = true): Promise<Review> {
    const stats = await this.stats(period, start);
    const previous = await this.db
      .select()
      .from(reviews)
      .where(and(eq(reviews.period, period), lt(reviews.periodStart, start)))
      .orderBy(desc(reviews.periodStart))
      .limit(1)
      .then(first);
    const lines = this.describe(period, start, stats);
    if (previous?.retro?.nextFocus) lines.push(`🎯 Focus annoncé la dernière fois : ${previous.retro.nextFocus}`);
    const advice = withAi ? await this.analyse(period, lines.join('\n')) : undefined;
    const content = [...lines, ...(advice ? ['', `💡 ${advice}`] : []), '', `Ta rétrospective : \`/bilan retro periode:${period === 'week' ? 'semaine' : 'mois'}\``].join('\n');
    const now = this.clock.now().toISOString();
    return (await this.db
      .insert(reviews)
      .values({ id: newId(), period, periodStart: start, stats, content, retro: null, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: [reviews.period, reviews.periodStart], set: { stats, content, updatedAt: now } })
      .returning()
      .then(first)) as Review;
  }

  async retro(period: ReviewPeriod, start: string, retro: Retrospective): Promise<Review> {
    if (!retro.wentWell.trim() && !retro.toImprove.trim() && !retro.nextFocus.trim()) throw new UserError('Rétrospective vide.');
    const review = (await this.get(period, start)) ?? (await this.generate(period, start, false));
    const clean = { wentWell: retro.wentWell.trim(), toImprove: retro.toImprove.trim(), nextFocus: retro.nextFocus.trim() };
    await this.db.update(reviews).set({ retro: clean, updatedAt: this.clock.now().toISOString() }).where(eq(reviews.id, review.id));
    return { ...review, retro: clean };
  }

  get(period: ReviewPeriod, start: string): Promise<Review | undefined> {
    return this.db.select().from(reviews).where(and(eq(reviews.period, period), eq(reviews.periodStart, start))).then(first);
  }

  history(period: ReviewPeriod, limit = 8): Promise<Review[]> {
    return this.db.select().from(reviews).where(eq(reviews.period, period)).orderBy(desc(reviews.periodStart)).limit(limit);
  }

  private describe(period: ReviewPeriod, start: string, s: ReviewStats): string[] {
    const title = period === 'week' ? `semaine du ${this.tz.formatDate(this.tz.atLocal(start, 12))}` : DateTime.fromISO(start).setLocale('fr').toFormat('LLLL yyyy');
    const out = [
      `📊 **${label[period]}** — ${title}`,
      `**Tâches** : ${s.tasksDone} terminée(s), ${s.tasksCreated} créée(s), ${s.tasksOverdue} en retard`,
      `**Engagements tenus** : ${s.commitmentsKept}${s.commitmentsLate ? ` (+ ${s.commitmentsLate} en retard)` : ''}`,
    ];
    if (s.habits.length) out.push(`**Habitudes** : ${s.habits.map((h) => `${h.title} ${h.logged}×`).join(' · ')}`);
    if (s.goals.length) out.push(`**Objectifs** : ${s.goals.map((g) => `${g.title} ${g.total ? Math.round((100 * g.done) / g.total) : 0} %`).join(' · ')}`);
    if (s.projectsActive.length) out.push(`**Projets actifs** : ${s.projectsActive.join(', ')}`);
    if (s.projectsIdle.length) out.push(`**Projets à l’arrêt** : ${s.projectsIdle.join(', ')}`);
    return out;
  }

  private async analyse(period: ReviewPeriod, facts: string): Promise<string | undefined> {
    try {
      const res = await this.llm.complete({
        purpose: 'analysis',
        system: `Tu es le coach personnel du propriétaire. À partir de ce ${label[period].toLowerCase()}, donne en 4 lignes maximum, en français : une tendance réelle (chiffres à l’appui) et deux ajustements concrets pour la période suivante. Pas de flatterie.`,
        messages: [{ role: 'user', content: facts }],
        maxOutputTokens: 300,
      });
      return res.text.trim() || undefined;
    } catch (err) {
      this.logger.warn({ err: errorMessage(err) }, 'Review analysis skipped');
      return undefined;
    }
  }
}
