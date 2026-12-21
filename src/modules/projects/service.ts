import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { Db } from '../../db/client.js';
import { projectEvents, projectNotes, projects, projectSteps, type Priority, type ProjectStatus } from './schema.js';

export type Project = typeof projects.$inferSelect;
export type ProjectStep = typeof projectSteps.$inferSelect;
export type ProjectDetails = Project & {
  steps: ProjectStep[];
  notes: (typeof projectNotes.$inferSelect)[];
  events: (typeof projectEvents.$inferSelect)[];
  progress: number;
};

const statusLabels: Record<ProjectStatus, string> = { active: 'actif', paused: 'en pause', archived: 'archivé', done: 'terminé' };

export class ProjectService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  async create(input: { title: string; description?: string; priority?: Priority; dueAt?: Date }): Promise<Project> {
    const title = input.title.trim();
    if (!title) throw new UserError('Titre de projet requis.');
    const now = this.now();
    const row: Project = {
      id: newId(),
      title,
      description: input.description?.trim() ?? '',
      status: 'active',
      priority: input.priority ?? 'medium',
      dueAt: input.dueAt?.toISOString() ?? null,
      lastActivityAt: now,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.transaction(async () => {
      await this.db.insert(projects).values(row);
      await this.event(row.id, 'created', title);
    });
    return row;
  }

  async find(idPrefix: string): Promise<Project> {
    return pickByPrefix(await this.db.select().from(projects), idPrefix, 'Projet');
  }

  async list(statuses: ProjectStatus[] = ['active', 'paused']): Promise<(Project & { progress: number })[]> {
    const rows = await this.db.select().from(projects).where(inArray(projects.status, statuses));
    const order: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
    const steps = rows.length ? await this.db.select().from(projectSteps).where(inArray(projectSteps.projectId, rows.map((p) => p.id))) : [];
    return rows
      .map((p) => ({ ...p, progress: this.progress(steps.filter((s) => s.projectId === p.id)) }))
      .sort((a, b) => order[a.priority] - order[b.priority] || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  }

  async details(idPrefix: string): Promise<ProjectDetails> {
    const p = await this.find(idPrefix);
    const steps = await this.steps(p.id);
    return {
      ...p,
      steps,
      notes: await this.db.select().from(projectNotes).where(eq(projectNotes.projectId, p.id)).orderBy(desc(projectNotes.createdAt)).limit(5),
      events: await this.db.select().from(projectEvents).where(eq(projectEvents.projectId, p.id)).orderBy(desc(projectEvents.id)).limit(10),
      progress: this.progress(steps),
    };
  }

  async update(idPrefix: string, patch: { title?: string; description?: string; priority?: Priority; dueAt?: Date | null; status?: ProjectStatus }): Promise<Project> {
    const p = await this.find(idPrefix);
    const changes: string[] = [];
    const set: Partial<Project> = {};
    const title = patch.title?.trim();
    if (title && title !== p.title) {
      set.title = title;
      changes.push(`titre → ${title}`);
    }
    if (patch.description !== undefined && patch.description !== p.description) {
      set.description = patch.description;
      changes.push('description');
    }
    if (patch.priority && patch.priority !== p.priority) {
      set.priority = patch.priority;
      changes.push(`priorité → ${patch.priority}`);
    }
    const due = patch.dueAt === undefined ? p.dueAt : (patch.dueAt?.toISOString() ?? null);
    if (due !== p.dueAt) {
      set.dueAt = due;
      changes.push(`échéance → ${due ?? 'aucune'}`);
    }
    if (patch.status && patch.status !== p.status) {
      set.status = patch.status;
      changes.push(`statut → ${statusLabels[patch.status]}`);
    }
    if (changes.length === 0) return p;
    await this.db.transaction(async () => {
      await this.db.update(projects).set({ ...set, updatedAt: this.now(), lastActivityAt: this.now() }).where(eq(projects.id, p.id));
      await this.event(p.id, patch.status && patch.status !== p.status ? 'status' : 'updated', changes.join(', '));
    });
    return this.find(p.id);
  }

  async addStep(idPrefix: string, title: string): Promise<ProjectStep> {
    const p = await this.find(idPrefix);
    if (!title.trim()) throw new UserError('Titre d’étape requis.');
    const now = this.now();
    const step: ProjectStep = {
      id: newId(),
      projectId: p.id,
      position: (await this.steps(p.id)).length + 1,
      title: title.trim(),
      status: 'todo',
      doneAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.transaction(async () => {
      await this.db.insert(projectSteps).values(step);
      await this.touch(p.id, 'step_added', step.title);
    });
    return step;
  }

  /** Completes a step by its 1-based number in the project. */
  async completeStep(idPrefix: string, position: number): Promise<ProjectStep> {
    const p = await this.find(idPrefix);
    const step = (await this.steps(p.id)).find((s) => s.position === position);
    if (!step) throw new UserError(`Étape ${position} introuvable dans « ${p.title} ».`);
    if (step.status === 'done') throw new UserError(`L’étape ${position} est déjà terminée.`);
    const now = this.now();
    await this.db.transaction(async () => {
      await this.db.update(projectSteps).set({ status: 'done', doneAt: now, updatedAt: now }).where(eq(projectSteps.id, step.id));
      await this.touch(p.id, 'step_done', step.title);
    });
    return { ...step, status: 'done', doneAt: now };
  }

  async addNote(idPrefix: string, content: string): Promise<void> {
    const p = await this.find(idPrefix);
    if (!content.trim()) throw new UserError('Note vide.');
    const now = this.now();
    await this.db.transaction(async () => {
      await this.db.insert(projectNotes).values({ id: newId(), projectId: p.id, content: content.trim(), createdAt: now, updatedAt: now });
      await this.touch(p.id, 'note', content.trim().slice(0, 80));
    });
  }

  /** Records activity coming from other modules (e.g. a linked task completed). */
  async touch(projectId: string, type: string, detail: string): Promise<void> {
    await this.db.update(projects).set({ lastActivityAt: this.now() }).where(eq(projects.id, projectId));
    await this.event(projectId, type, detail);
  }

  private async steps(projectId: string): Promise<ProjectStep[]> {
    return this.db.select().from(projectSteps).where(eq(projectSteps.projectId, projectId)).orderBy(asc(projectSteps.position));
  }

  private progress(steps: ProjectStep[]): number {
    return steps.length ? Math.round((100 * steps.filter((s) => s.status === 'done').length) / steps.length) : 0;
  }

  private async event(projectId: string, type: string, detail: string): Promise<void> {
    await this.db.insert(projectEvents).values({ projectId, at: this.now(), type, detail });
  }

  private now(): string {
    return this.clock.now().toISOString();
  }
}
