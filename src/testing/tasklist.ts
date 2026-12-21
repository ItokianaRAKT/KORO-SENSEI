import type { Clock } from '../core/clock.js';
import type { RemoteTask, RemoteTaskInput, TaskListPort } from '../modules/tasksync/port.js';

/** In-memory Google Tasks: every write stamps `updated` with the clock (plus a tick, like a remote server). */
export class FakeTaskList implements TaskListPort {
  readonly lists = new Map<string, string>();
  readonly tasks = new Map<string, RemoteTask>();
  private n = 0;
  private tick = 0;
  constructor(private readonly clock: Clock) {}

  private stamp(): string {
    return new Date(this.clock.now().getTime() + ++this.tick).toISOString();
  }
  async ensureList(title: string) {
    for (const [id, t] of this.lists) if (t === title) return id;
    const id = `list${this.lists.size + 1}`;
    this.lists.set(id, title);
    return id;
  }
  async changes(_listId: string, updatedMin?: string) {
    return [...this.tasks.values()].filter((t) => !updatedMin || t.updated >= updatedMin).map((t) => ({ ...t }));
  }
  async insert(_listId: string, task: RemoteTaskInput) {
    const t: RemoteTask = { ...task, id: `g${++this.n}`, deleted: false, updated: this.stamp() };
    this.tasks.set(t.id, t);
    return { ...t };
  }
  async patch(_listId: string, id: string, task: RemoteTaskInput) {
    return this.edit(id, task);
  }
  async remove(_listId: string, id: string) {
    this.edit(id, { deleted: true });
  }
  /** A change made directly in Google Tasks. */
  edit(id: string, patch: Partial<RemoteTask>): RemoteTask {
    const t = this.tasks.get(id);
    if (!t) throw new Error(`no remote task ${id}`);
    Object.assign(t, patch, { updated: this.stamp() });
    return { ...t };
  }
  /** A task created directly in Google Tasks. */
  async addRemote(task: Partial<RemoteTaskInput> & { title: string }) {
    return this.insert('list1', { notes: '', completed: false, ...task });
  }
}
