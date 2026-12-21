import { eq, inArray } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { Db } from '../../db/client.js';
import type { ProjectService } from '../projects/service.js';
import { goals, type GoalStatus, type Horizon } from './schema.js';

export type Goal = typeof goals.$inferSelect;

export class GoalService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly projects: ProjectService,
  ) {}

  create(input: { title: string; description?: string; horizon: Horizon; dueAt?: Date; projectId?: string }): Goal {
    const title = input.title.trim();
    if (!title) throw new UserError('Titre d’objectif requis.');
    const now = this.clock.now().toISOString();
    const row: Goal = {
      id: newId(),
      title,
      description: input.description?.trim() ?? '',
      horizon: input.horizon,
      status: 'active',
      dueAt: input.dueAt?.toISOString() ?? null,
      projectId: input.projectId ? this.projects.find(input.projectId).id : null,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(goals).values(row).run();
    return row;
  }

  find(idPrefix: string): Goal {
    return pickByPrefix(this.db.select().from(goals).all(), idPrefix, 'Objectif');
  }

  list(statuses: GoalStatus[] = ['active']): Goal[] {
    const order: Record<Horizon, number> = { short: 0, medium: 1, long: 2 };
    return this.db
      .select()
      .from(goals)
      .where(inArray(goals.status, statuses))
      .all()
      .sort((a, b) => order[a.horizon] - order[b.horizon] || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  }

  update(idPrefix: string, patch: { title?: string; description?: string; status?: GoalStatus; dueAt?: Date | null; horizon?: Horizon }): Goal {
    const g = this.find(idPrefix);
    const set: Partial<Goal> = { updatedAt: this.clock.now().toISOString() };
    if (patch.title?.trim()) set.title = patch.title.trim();
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.status) set.status = patch.status;
    if (patch.horizon) set.horizon = patch.horizon;
    if (patch.dueAt !== undefined) set.dueAt = patch.dueAt?.toISOString() ?? null;
    this.db.update(goals).set(set).where(eq(goals.id, g.id)).run();
    return this.find(g.id);
  }
}
