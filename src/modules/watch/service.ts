import { and, eq, inArray } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { Db } from '../../db/client.js';
import type { Recurrence } from '../../runtime/jobs/recurrence.js';
import type { JobContext, Scheduler } from '../../runtime/jobs/scheduler.js';
import type { NotificationService } from '../../runtime/notifications/service.js';
import type { ResearchService } from '../research/service.js';
import { formatSources } from '../research/service.js';
import { watchHits, watchTopics, type WatchFrequency } from './schema.js';

export type WatchTopic = typeof watchTopics.$inferSelect;
const JOB = 'watch.run';
const jobKey = (id: string) => `watch:${id}`;

export class WatchService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly scheduler: Scheduler,
    private readonly research: ResearchService,
    private readonly notifications: NotificationService,
    private readonly logger: Logger,
  ) {
    scheduler.register(JOB, (ctx) => this.onJob(ctx));
  }

  create(input: { query: string; frequency: WatchFrequency; hour?: number }): WatchTopic {
    const query = input.query.trim();
    if (!query) throw new UserError('Sujet de veille requis.');
    if (!this.research.available) throw new UserError('Recherche web non configurée : la veille a besoin de TAVILY_API_KEY.');
    const hour = input.hour ?? 9;
    if (hour < 0 || hour > 23) throw new UserError('Heure invalide (0-23).');
    const now = this.clock.now().toISOString();
    const row: WatchTopic = { id: newId(), query, frequency: input.frequency, hour, active: true, lastRunAt: null, createdAt: now, updatedAt: now };
    this.db.transaction(() => {
      this.db.insert(watchTopics).values(row).run();
      this.arm(row);
    });
    return row;
  }

  list(): WatchTopic[] {
    return this.db.select().from(watchTopics).all();
  }

  find(idPrefix: string): WatchTopic {
    return pickByPrefix(this.list(), idPrefix, 'Veille');
  }

  setActive(idPrefix: string, active: boolean): WatchTopic {
    const t = this.find(idPrefix);
    this.db.update(watchTopics).set({ active, updatedAt: this.clock.now().toISOString() }).where(eq(watchTopics.id, t.id)).run();
    if (active) this.arm(t);
    else this.scheduler.cancel(jobKey(t.id));
    return { ...t, active };
  }

  delete(idPrefix: string): WatchTopic {
    const t = this.find(idPrefix);
    this.scheduler.cancel(jobKey(t.id));
    this.db.delete(watchTopics).where(eq(watchTopics.id, t.id)).run();
    return t;
  }

  /** Searches, keeps only URLs never seen for this topic, notifies a summary of what is new. */
  async run(idPrefix: string, occurrenceKey: string): Promise<number> {
    const t = this.find(idPrefix);
    const results = await this.research.search(t.query, { maxResults: 8, days: t.frequency === 'daily' ? 2 : 8 });
    const now = this.clock.now().toISOString();
    const known = new Set(
      results.length
        ? this.db
            .select({ url: watchHits.url })
            .from(watchHits)
            .where(and(eq(watchHits.topicId, t.id), inArray(watchHits.url, results.map((r) => r.url))))
            .all()
            .map((r) => r.url)
        : [],
    );
    const fresh = results.filter((r) => !known.has(r.url));
    this.db.update(watchTopics).set({ lastRunAt: now }).where(eq(watchTopics.id, t.id)).run();
    if (fresh.length === 0) return 0;
    const summary = await this.research.summarize(`Quoi de neuf sur : ${t.query}`, fresh, 700);
    this.db.transaction(() => {
      for (const r of fresh)
        this.db
          .insert(watchHits)
          .values({ id: newId(), topicId: t.id, url: r.url, title: r.title, notified: true, createdAt: now, updatedAt: now })
          .onConflictDoNothing()
          .run();
      this.notifications.enqueue({
        dedupeKey: `watch:${t.id}:${occurrenceKey}`,
        kind: 'watch',
        content: `📡 **Veille « ${t.query} »** — ${fresh.length} nouveauté(s)\n\n${summary}\n\n${formatSources(fresh)}\n_Contenu issu du web : à vérifier._`,
      });
    });
    return fresh.length;
  }

  private async onJob(ctx: JobContext): Promise<void> {
    const t = this.db.select().from(watchTopics).where(eq(watchTopics.id, String(ctx.payload.topicId))).get();
    if (!t?.active) return;
    const n = await this.run(t.id, ctx.scheduledFor.toISOString());
    this.logger.info({ topic: t.query, fresh: n }, 'Watch topic checked');
  }

  private arm(t: WatchTopic): void {
    const recurrence: Recurrence =
      t.frequency === 'daily' ? { kind: 'daily', hour: t.hour, minute: 0 } : { kind: 'weekly', weekdays: [1], hour: t.hour, minute: 0 };
    this.scheduler.ensureRecurring({ type: JOB, dedupeKey: jobKey(t.id), recurrence, payload: { topicId: t.id } });
  }
}
