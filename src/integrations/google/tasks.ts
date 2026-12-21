import type { RemoteTask, RemoteTaskInput, TaskListPort } from '../../modules/tasksync/port.js';
import { collectPages } from '../http.js';
import type { GoogleAuth } from './oauth.js';

const BASE = 'https://tasks.googleapis.com/tasks/v1';

interface GTask {
  id: string;
  title?: string;
  notes?: string;
  status?: 'needsAction' | 'completed';
  due?: string;
  deleted?: boolean;
  updated: string;
}

/** Google Tasks over its REST API. */
export class GoogleTasks implements TaskListPort {
  constructor(private readonly auth: GoogleAuth) {}

  async ensureList(title: string): Promise<string> {
    const lists = await collectPages(async (pageToken) => {
      const r = await this.auth.request<{ items?: { id: string; title: string }[]; nextPageToken?: string }>({ url: `${BASE}/users/@me/lists`, query: { maxResults: 100, pageToken } });
      return { items: r.items ?? [], next: r.nextPageToken };
    });
    const found = lists.find((l) => l.title === title);
    if (found) return found.id;
    return (await this.auth.request<{ id: string }>({ method: 'POST', url: `${BASE}/users/@me/lists`, body: { title } })).id;
  }

  async changes(listId: string, updatedMin?: string): Promise<RemoteTask[]> {
    const items = await collectPages(async (pageToken) => {
      const r = await this.auth.request<{ items?: GTask[]; nextPageToken?: string }>({
        url: `${BASE}/lists/${encodeURIComponent(listId)}/tasks`,
        query: { showCompleted: true, showDeleted: true, showHidden: true, maxResults: 100, updatedMin, pageToken },
      });
      return { items: r.items ?? [], next: r.nextPageToken };
    });
    return items.map(toRemote);
  }

  async insert(listId: string, task: RemoteTaskInput): Promise<RemoteTask> {
    return toRemote(await this.auth.request<GTask>({ method: 'POST', url: `${BASE}/lists/${encodeURIComponent(listId)}/tasks`, body: toBody(task) }));
  }

  async patch(listId: string, id: string, task: RemoteTaskInput): Promise<RemoteTask> {
    return toRemote(await this.auth.request<GTask>({ method: 'PATCH', url: `${BASE}/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(id)}`, body: toBody(task) }));
  }

  async remove(listId: string, id: string): Promise<void> {
    await this.auth.request({ method: 'DELETE', url: `${BASE}/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(id)}` });
  }
}

function toBody(t: RemoteTaskInput): Record<string, unknown> {
  // Google Tasks stores only the date of `due`; null clears it, `completed: null` reopens.
  return { title: t.title, notes: t.notes, due: t.due ? `${t.due}T00:00:00.000Z` : null, status: t.completed ? 'completed' : 'needsAction', ...(t.completed ? {} : { completed: null }) };
}

function toRemote(t: GTask): RemoteTask {
  return { id: t.id, title: t.title ?? '', notes: t.notes ?? '', due: t.due?.slice(0, 10), completed: t.status === 'completed', deleted: t.deleted === true, updated: t.updated };
}
