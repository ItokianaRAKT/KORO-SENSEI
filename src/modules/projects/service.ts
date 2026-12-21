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

  create(input: { title: string; description?: string; priority?: Priority; dueAt?: Date }): Project {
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
    this.db.transaction(() => {
      this.db.insert(projects).values(row).run();
      this.event(row.id, 'created', title);
    });
    return row;
  }

  find(idPrefix: string): Project {
    return pickByPrefix(this.db.select().from(projects).all(), idPrefix, 'Projet');
  }

  list(statuses: ProjectStatus[] = ['active', 'paused']): (Project & { progress: number })[] {
    const rows = this.db.select().from(projects).where(inArray(projects.status, statuses)).all();
    const order: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
    return rows
      .map((p) => ({ ...p, progress: this.progress(this.steps(p.id)) }))
      .sort((a, b) => order[a.priority] - order[b.priority] || (a.dueAt ?? '9').localeCompare(b.dueAt ?? '9'));
  }

  details(idPrefix: string): ProjectDetails {
    const p = this.find(idPrefix);
    const steps = this.steps(p.id);
    return {
      ...p,
      steps,
      notes: this.db.select().from(projectNotes).where(eq(projectNotes.projectId, p.id)).orderBy(desc(projectNotes.createdAt)).limit(5).all(),
      events: this.db.select().from(projectEvents).where(eq(projectEvents.projectId, p.id)).orderBy(desc(projectEvents.id)).limit(10).all(),
      progress: this.progress(steps),
    };
  }

  update(idPrefix: string, patch: { title?: string; description?: string; priority?: Priority; dueAt?: Date | null; status?: ProjectStatus }): Project {
    const p = this.find(idPrefix);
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
    this.db.transaction(() => {
      this.db.update(projects).set({ ...set, updatedAt: this.now(), lastActivityAt: this.now() }).where(eq(projects.id, p.id)).run();
      this.event(p.id, patch.status && patch.status !== p.status ? 'status' : 'updated', changes.join(', '));
    });
    return this.find(p.id);
  }

  addStep(idPrefix: string, title: string): ProjectStep {
    const p = this.find(idPrefix);
    if (!title.trim()) throw new UserError('Titre d’étape requis.');
    const now = this.now();
    const step: ProjectStep = {
      id: newId(),
      projectId: p.id,
      position: this.steps(p.id).length + 1,
      title: title.trim(),
      status: 'todo',
      doneAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.db.transaction(() => {
      this.db.insert(projectSteps).values(step).run();
      this.touch(p.id, 'step_added', step.title);
    });
    return step;
  }

  /** Completes a step by its 1-based number in the project. */
  completeStep(idPrefix: string, position: number): ProjectStep {
    const p = this.find(idPrefix);
    const step = this.steps(p.id).find((s) => s.position === position);
    if (!step) throw new UserError(`Étape ${position} introuvable dans « ${p.title} ».`);
    if (step.status === 'done') throw new UserError(`L’étape ${position} est déjà terminée.`);
    const now = this.now();
    this.db.transaction(() => {
      this.db.update(projectSteps).set({ status: 'done', doneAt: now, updatedAt: now }).where(eq(projectSteps.id, step.id)).run();
      this.touch(p.id, 'step_done', step.title);
    });
    return { ...step, status: 'done', doneAt: now };
  }

  addNote(idPrefix: string, content: string): void {
    const p = this.find(idPrefix);
    if (!content.trim()) throw new UserError('Note vide.');
    const now = this.now();
    this.db.transaction(() => {
      this.db.insert(projectNotes).values({ id: newId(), projectId: p.id, content: content.trim(), createdAt: now, updatedAt: now }).run();
      this.touch(p.id, 'note', content.trim().slice(0, 80));
    });
  }

  /** Records activity coming from other modules (e.g. a linked task completed). */
  touch(projectId: string, type: string, detail: string): void {
    this.db.update(projects).set({ lastActivityAt: this.now() }).where(eq(projects.id, projectId)).run();
    this.event(projectId, type, detail);
  }

  private steps(projectId: string): ProjectStep[] {
    return this.db.select().from(projectSteps).where(eq(projectSteps.projectId, projectId)).orderBy(asc(projectSteps.position)).all();
  }

  private progress(steps: ProjectStep[]): number {
    return steps.length ? Math.round((100 * steps.filter((s) => s.status === 'done').length) / steps.length) : 0;
  }

  private event(projectId: string, type: string, detail: string): void {
    this.db.insert(projectEvents).values({ projectId, at: this.now(), type, detail }).run();
  }

  private now(): string {
    return this.clock.now().toISOString();
  }
}
