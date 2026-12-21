import { and, desc, eq, gte } from 'drizzle-orm';
import type { AiUsage } from '../ai/usage.js';
import type { Clock } from '../core/clock.js';
import { errorMessage } from '../core/errors.js';
import type { TimeZone } from '../core/time.js';
import { first, type Db } from '../db/client.js';
import type { GoogleAuth } from '../integrations/google/oauth.js';
import type { CalendarService } from '../modules/calendar/service.js';
import type { GoalService } from '../modules/goals/service.js';
import type { HabitService } from '../modules/habits/service.js';
import type { NotionService } from '../modules/notion/service.js';
import type { ProjectService } from '../modules/projects/service.js';
import type { ReminderService } from '../modules/reminders/service.js';
import type { TaskService } from '../modules/tasks/service.js';
import type { AutonomyService } from '../security/autonomy.js';
import { jobRuns, jobs } from './jobs/schema.js';
import { monitorCycles } from './monitoring/schema.js';
import type { NotificationService } from './notifications/service.js';

const DAY = 86_400_000;

export interface Dashboard {
  today: { overdue: number; dueToday: number; habitsDone: number; habitsDue: number; nextReminder?: { at: Date; message: string }; nextEvent?: { at: Date; title: string } | { error: string } };
  goals: { title: string; percent: number }[];
  projects: { active: number; idle: string[] };
  ai: { calls: number; tokens: number; errors: number; remaining: number };
  system: {
    initiatives: Date | 'indefinite' | null;
    notificationsPausedUntil?: Date;
    google: 'connected' | 'error' | 'disconnected' | 'not_configured';
    notion: boolean;
    lastCycle?: string;
    failedJobs: number;
    errors24h: number;
  };
}

/** Read-only overview across modules for /dashboard. */
export class DashboardService {
  constructor(
    private readonly d: {
      db: Db;
      clock: Clock;
      tz: TimeZone;
      tasks: TaskService;
      habits: HabitService;
      reminders: ReminderService;
      calendar: CalendarService;
      goals: GoalService;
      projects: ProjectService;
      usage: AiUsage;
      autonomy: AutonomyService;
      notifications: NotificationService;
      google: GoogleAuth;
      notion: NotionService;
    },
  ) {}

  async build(): Promise<Dashboard> {
    const { db, clock, tz, tasks, habits, reminders, goals, projects, usage, google } = this.d;
    const now = clock.now();
    const due = await tasks.list({ dueBefore: tz.atLocal(tz.localDate(now), 23, 59) });
    const todayHabits = (await habits.list()).filter((h) => h.dueToday);
    const next = (await reminders.list(['active'])).filter((r) => r.nextAt).sort((a, b) => (a.nextAt as Date).getTime() - (b.nextAt as Date).getTime())[0];
    const activeGoals = await goals.list();
    const progress = await Promise.all(activeGoals.map((g) => tasks.goalProgress(g.id)));
    const active = await projects.list(['active']);
    const g = await google.status();
    const since = new Date(now.getTime() - DAY).toISOString();
    return {
      today: {
        overdue: due.filter((t) => new Date(t.dueAt as string) < now).length,
        dueToday: due.filter((t) => new Date(t.dueAt as string) >= now).length,
        habitsDone: todayHabits.filter((h) => h.doneToday).length,
        habitsDue: todayHabits.length,
        nextReminder: next ? { at: next.nextAt as Date, message: next.message } : undefined,
        nextEvent: await this.nextEvent(),
      },
      goals: activeGoals.map((x, i) => ({ title: x.title, percent: progress[i]!.total ? Math.round((100 * progress[i]!.done) / progress[i]!.total) : 0 })),
      projects: { active: active.length, idle: active.filter((p) => now.getTime() - new Date(p.lastActivityAt).getTime() > 7 * DAY).map((p) => p.title) },
      ai: { ...(await usage.usedToday()), remaining: await usage.remainingToday() },
      system: {
        initiatives: await this.d.autonomy.initiativesPausedUntil(),
        notificationsPausedUntil: await this.d.notifications.pausedUntil(),
        google: !g.configured ? 'not_configured' : g.connected ? 'connected' : g.error ? 'error' : 'disconnected',
        notion: this.d.notion.configured(),
        lastCycle: (await db.select().from(monitorCycles).orderBy(desc(monitorCycles.slot)).limit(1).then(first))?.slot,
        failedJobs: (await db.select({ id: jobs.id }).from(jobs).where(eq(jobs.status, 'failed'))).length,
        errors24h: (await db.select({ id: jobRuns.id }).from(jobRuns).where(and(eq(jobRuns.status, 'error'), gte(jobRuns.startedAt, since)))).length,
      },
    };
  }

  private async nextEvent(): Promise<Dashboard['today']['nextEvent']> {
    const { calendar, clock, tz } = this.d;
    if (!(await calendar.connected())) return undefined;
    try {
      const now = clock.now();
      const e = (await calendar.agenda(tz.localDate(now), 7)).find((x) => !x.allDay && x.start >= now);
      return e ? { at: e.start, title: e.title } : undefined;
    } catch (err) {
      return { error: errorMessage(err) };
    }
  }
}
