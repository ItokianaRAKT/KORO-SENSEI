import { and, eq, inArray, isNotNull, lte } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { Db } from '../../db/client.js';
import type { GoalService } from '../goals/service.js';
import type { Priority } from '../projects/schema.js';
import type { ProjectService } from '../projects/service.js';
import { tasks, type TaskStatus } from './schema.js';

export type Task = typeof tasks.$inferSelect;

export interface TaskInput {
  title: string;
  notes?: string;
  parentId?: string;
  projectId?: string;
  goalId?: string;
  priority?: Priority;
  dueAt?: Date;
  estimateMin?: number;
}

export interface TaskFilter {
  statuses?: TaskStatus[];
  projectId?: string;
  goalId?: string;
  /** Only tasks due at or before this instant. */
  dueBefore?: Date;
}

const OPEN: TaskStatus[] = ['todo', 'doing'];
const prioOrder: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

export class TaskService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly projects: ProjectService,
    private readonly goals: GoalService,
  ) {}

  create(input: TaskInput): Task {
    const title = input.title.trim();
    if (!title) throw new UserError('Titre de tâche requis.');
    const parent = input.parentId ? this.find(input.parentId) : undefined;
    // Subtasks inherit their parent's links unless given explicitly.
    const projectId = input.projectId ? this.projects.find(input.projectId).id : (parent?.projectId ?? null);
    const goalId = input.goalId ? this.goals.find(input.goalId).id : (parent?.goalId ?? null);
    if (input.estimateMin !== undefined && input.estimateMin <= 0) throw new UserError('Estimation invalide.');
    const now = this.clock.now().toISOString();
    const row: Task = {
      id: newId(),
      title,
      notes: input.notes?.trim() ?? '',
      parentId: parent?.id ?? null,
      projectId,
      goalId,
      priority: input.priority ?? parent?.priority ?? 'medium',
      status: 'todo',
      dueAt: input.dueAt?.toISOString() ?? null,
      estimateMin: input.estimateMin ?? null,
      doneAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.db.insert(tasks).values(row).run();
    if (projectId) this.projects.touch(projectId, 'task_added', title);
    return row;
  }

  find(idPrefix: string): Task {
    return pickByPrefix(this.db.select().from(tasks).all(), idPrefix, 'Tâche');
  }

  /** Open tasks by default, sorted by due date then priority. */
  list(filter: TaskFilter = {}): Task[] {
    const conds = [inArray(tasks.status, filter.statuses ?? OPEN)];
    if (filter.projectId) conds.push(eq(tasks.projectId, filter.projectId));
    if (filter.goalId) conds.push(eq(tasks.goalId, filter.goalId));
    if (filter.dueBefore) conds.push(isNotNull(tasks.dueAt), lte(tasks.dueAt, filter.dueBefore.toISOString()));
    return this.db
      .select()
      .from(tasks)
      .where(and(...conds))
      .all()
      .sort((a, b) => (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9') || prioOrder[a.priority] - prioOrder[b.priority]);
  }

  subtasks(parentId: string): Task[] {
    return this.db.select().from(tasks).where(eq(tasks.parentId, parentId)).all();
  }

  setStatus(idPrefix: string, status: TaskStatus): Task {
    const t = this.find(idPrefix);
    if (t.status === status) return t;
    if (status === 'done') {
      const open = this.subtasks(t.id).filter((s) => OPEN.includes(s.status));
      if (open.length) throw new UserError(`${open.length} sous-tâche(s) encore ouverte(s) : ${open.map((s) => s.title).join(', ')}.`);
    }
    const now = this.clock.now().toISOString();
    const doneAt = status === 'done' ? now : null;
    this.db.update(tasks).set({ status, doneAt, updatedAt: now }).where(eq(tasks.id, t.id)).run();
    if (t.projectId && (status === 'done' || status === 'cancelled'))
      this.projects.touch(t.projectId, status === 'done' ? 'task_done' : 'task_cancelled', t.title);
    return { ...t, status, doneAt, updatedAt: now };
  }

  update(idPrefix: string, patch: { title?: string; notes?: string; priority?: Priority; dueAt?: Date | null; estimateMin?: number | null }): Task {
    const t = this.find(idPrefix);
    const now = this.clock.now().toISOString();
    const set: Partial<Task> = { updatedAt: now };
    if (patch.title?.trim()) set.title = patch.title.trim();
    if (patch.notes !== undefined) set.notes = patch.notes;
    if (patch.priority) set.priority = patch.priority;
    if (patch.dueAt !== undefined) set.dueAt = patch.dueAt?.toISOString() ?? null;
    if (patch.estimateMin !== undefined) set.estimateMin = patch.estimateMin;
    this.db.update(tasks).set(set).where(eq(tasks.id, t.id)).run();
    return this.find(t.id);
  }

  /** Completion ratio of the tasks linked to a goal (cancelled tasks excluded). */
  goalProgress(goalId: string): { done: number; total: number } {
    const linked = this.db.select().from(tasks).where(eq(tasks.goalId, goalId)).all().filter((t) => t.status !== 'cancelled');
    return { done: linked.filter((t) => t.status === 'done').length, total: linked.length };
  }
}
