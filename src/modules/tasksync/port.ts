/** A task in the owner's external task list (Google Tasks today). */
export interface RemoteTask {
  id: string;
  /** External text: untrusted. */
  title: string;
  notes: string;
  /** Local due date YYYY-MM-DD (external lists keep no time of day). */
  due?: string;
  completed: boolean;
  deleted: boolean;
  /** Last modification on the remote side (ISO). */
  updated: string;
}

export type RemoteTaskInput = Pick<RemoteTask, 'title' | 'notes' | 'due' | 'completed'>;

export interface TaskListPort {
  /** Id of the list with this title, created if missing. */
  ensureList(title: string): Promise<string>;
  /** Tasks changed since `updatedMin` (all when omitted), including completed and deleted ones. */
  changes(listId: string, updatedMin?: string): Promise<RemoteTask[]>;
  insert(listId: string, task: RemoteTaskInput): Promise<RemoteTask>;
  patch(listId: string, id: string, task: RemoteTaskInput): Promise<RemoteTask>;
  remove(listId: string, id: string): Promise<void>;
}
