import { and, eq } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import type { Logger } from '../../core/logger.js';
import type { SettingsService } from '../../core/settings.js';
import type { TimeZone } from '../../core/time.js';
import type { Db } from '../../db/client.js';
import { tasks } from '../tasks/schema.js';
import type { Task, TaskService } from '../tasks/service.js';
import type { RemoteTask, RemoteTaskInput, TaskListPort } from './port.js';
import { externalLinks } from './schema.js';

export const LIST_TITLE = 'Kuro-sensei';
const PROVIDER = 'google_tasks';
type Link = typeof externalLinks.$inferSelect;

export interface SyncReport {
  pulled: { created: number; updated: number; closed: number };
  pushed: { created: number; updated: number; removed: number };
  skipped: string[];
}

/**
 * Two-way reconciliation between internal tasks (source of truth) and a dedicated external list.
 * A change on one side only is copied to the other; when both sides changed since the last sync, the most recent wins.
 * Remote deletion cancels the internal task; cancelling or deleting internally removes the remote task.
 */
export class TaskSyncService {
  private running?: Promise<SyncReport>;

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly tz: TimeZone,
    private readonly settings: SettingsService,
    private readonly tasks: TaskService,
    private readonly port: TaskListPort,
    private readonly isConnected: () => Promise<boolean>,
    private readonly logger: Logger,
  ) {}

  connected(): Promise<boolean> {
    return this.isConnected();
  }

  /** Runs one reconciliation (concurrent calls share it); null when Google Tasks is not connected. */
  async sync(): Promise<SyncReport | null> {
    if (!(await this.isConnected())) return null;
    this.running ??= this.run().finally(() => (this.running = undefined));
    return this.running;
  }

  /** Forgets the mapping (e.g. after disconnecting): the next sync starts from scratch. */
  async reset(): Promise<void> {
    await this.db.delete(externalLinks).where(eq(externalLinks.provider, PROVIDER));
    await this.settings.set('gtasks.listId', '');
    await this.settings.set('gtasks.cursor', '');
  }

  private async run(): Promise<SyncReport> {
    const report: SyncReport = { pulled: { created: 0, updated: 0, closed: 0 }, pushed: { created: 0, updated: 0, removed: 0 }, skipped: [] };
    const startedAt = this.clock.now();
    let listId = await this.settings.get('gtasks.listId', '');
    if (!listId) {
      listId = await this.port.ensureList(LIST_TITLE);
      await this.settings.set('gtasks.listId', listId);
    }
    const cursor = await this.settings.get('gtasks.cursor', '');
    // Small overlap: remote clocks and our cursor may differ slightly; re-reading a change is harmless.
    const since = cursor ? new Date(new Date(cursor).getTime() - 5 * 60_000).toISOString() : undefined;
    for (const remote of await this.port.changes(listId, since)) await this.pull(remote, report);
    await this.push(listId, report);
    await this.settings.set('gtasks.cursor', startedAt.toISOString());
    this.logger.info({ ...report.pulled, ...report.pushed, skipped: report.skipped.length }, 'Google Tasks sync done');
    return report;
  }

  private async pull(remote: RemoteTask, report: SyncReport): Promise<void> {
    const link = await this.link({ externalId: remote.id });
    if (!link) {
      if (remote.deleted || remote.completed || !remote.title.trim()) return; // nothing to import
      // After a reset or a reconnection the list still holds our former exports: match them instead of duplicating.
      const twin = await this.unlinkedOpenTask(remote.title.trim());
      if (twin) {
        await this.saveLink(twin, remote);
        return;
      }
      const t = await this.tasks.create({ title: remote.title, notes: remote.notes, dueAt: remote.due ? this.tz.atLocal(remote.due, 23, 59) : undefined });
      await this.saveLink(t, remote);
      report.pulled.created++;
      return;
    }
    if (remote.updated <= link.remoteUpdatedAt) return; // our own write, or already seen
    const local = await this.task(link.entityId);
    if (!local) return; // deleted internally: push() removes it remotely
    const localChanged = local.updatedAt > link.localUpdatedAt;
    if (localChanged && local.updatedAt > remote.updated) return; // both changed, internal is newer: push() wins
    try {
      if (remote.deleted) {
        if (local.status === 'todo' || local.status === 'doing') await this.tasks.setStatus(local.id, 'cancelled');
        await this.db.delete(externalLinks).where(and(eq(externalLinks.provider, PROVIDER), eq(externalLinks.entityId, local.id)));
        report.pulled.closed++;
        return;
      }
      await this.tasks.update(local.id, { title: remote.title, notes: remote.notes, dueAt: this.mergeDue(local.dueAt, remote.due) });
      if (remote.completed && local.status !== 'done') await this.tasks.setStatus(local.id, 'done');
      if (!remote.completed && local.status === 'done') await this.tasks.setStatus(local.id, 'todo');
      report.pulled.updated++;
    } catch (err) {
      if (!(err instanceof UserError)) throw err;
      report.skipped.push(`« ${local.title} » : ${err.message}`);
    }
    await this.saveLink((await this.task(local.id)) as Task, remote);
  }

  private async push(listId: string, report: SyncReport): Promise<void> {
    const links = await this.db.select().from(externalLinks).where(eq(externalLinks.provider, PROVIDER));
    const byTask = new Map(links.map((l) => [l.entityId, l]));
    const all = await this.db.select().from(tasks);
    const ids = new Set(all.map((t) => t.id));
    for (const l of links.filter((x) => !ids.has(x.entityId))) {
      await this.removeRemote(listId, l);
      report.pushed.removed++;
    }
    for (const t of all) {
      const link = byTask.get(t.id);
      if (!link) {
        if (t.status !== 'todo' && t.status !== 'doing') continue; // only open tasks are exported
        await this.saveLink(t, await this.port.insert(listId, this.toRemote(t)));
        report.pushed.created++;
      } else if (t.updatedAt > link.localUpdatedAt) {
        if (t.status === 'cancelled') {
          await this.removeRemote(listId, link);
          report.pushed.removed++;
        } else {
          await this.saveLink(t, await this.port.patch(listId, link.externalId, this.toRemote(t)));
          report.pushed.updated++;
        }
      }
    }
  }

  private async removeRemote(listId: string, link: Link): Promise<void> {
    try {
      await this.port.remove(listId, link.externalId);
    } catch (err) {
      if (!(err instanceof UserError && 'kind' in err && err.kind === 'not_found')) throw err;
    }
    await this.db.delete(externalLinks).where(and(eq(externalLinks.provider, PROVIDER), eq(externalLinks.externalId, link.externalId)));
  }

  private toRemote(t: Task): RemoteTaskInput {
    return { title: t.title, notes: t.notes, due: t.dueAt ? this.tz.localDate(new Date(t.dueAt)) : undefined, completed: t.status === 'done' };
  }

  /** The external side has no time of day: keep ours when the date did not change. */
  private mergeDue(local: string | null, remote?: string): Date | null {
    if (!remote) return null;
    if (local && this.tz.localDate(new Date(local)) === remote) return new Date(local);
    return this.tz.atLocal(remote, 23, 59);
  }

  private async saveLink(t: Task, remote: RemoteTask): Promise<void> {
    const now = this.clock.now().toISOString();
    const row = { externalId: remote.id, remoteUpdatedAt: remote.updated, localUpdatedAt: t.updatedAt, syncedAt: now };
    await this.db
      .insert(externalLinks)
      .values({ provider: PROVIDER, entityId: t.id, ...row })
      .onConflictDoUpdate({ target: [externalLinks.provider, externalLinks.entityId], set: row });
  }

  private async link(by: { externalId: string }): Promise<Link | undefined> {
    return (await this.db.select().from(externalLinks).where(and(eq(externalLinks.provider, PROVIDER), eq(externalLinks.externalId, by.externalId))))[0];
  }

  private async unlinkedOpenTask(title: string): Promise<Task | undefined> {
    const linked = new Set((await this.db.select({ id: externalLinks.entityId }).from(externalLinks).where(eq(externalLinks.provider, PROVIDER))).map((l) => l.id));
    return (await this.tasks.list()).find((t) => t.title === title && !linked.has(t.id));
  }

  private async task(id: string): Promise<Task | undefined> {
    return (await this.db.select().from(tasks).where(eq(tasks.id, id)))[0];
  }
}
