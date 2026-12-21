import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { shortId } from '../../core/ids.js';
import { watchFrequencies } from './schema.js';
import type { WatchService } from './service.js';

export function watchTools(watch: WatchService) {
  return [
    defineTool({
      name: 'watch_create',
      description: 'Crée une veille web persistante : recherche régulière et notification des nouveautés.',
      capability: 'watch.write',
      defaultLevel: 'auto',
      schema: z.object({ query: z.string(), frequency: z.enum(watchFrequencies), hour: z.number().int().min(0).max(23).optional() }),
      summary: (a) => `Créer une veille « ${a.query} » (${a.frequency})`,
      run: async (a) => ({ id: shortId((await watch.create(a)).id) }),
    }),
    defineTool({
      name: 'watch_list',
      description: 'Liste les veilles.',
      capability: 'watch.read',
      defaultLevel: 'auto',
      schema: z.object({}),
      summary: () => 'Lister les veilles',
      run: async () => (await watch.list()).map((t) => ({ id: shortId(t.id), query: t.query, frequency: t.frequency, hour: t.hour, active: t.active, lastRunAt: t.lastRunAt })),
    }),
    defineTool({
      name: 'watch_delete',
      description: 'Supprime une veille.',
      capability: 'watch.delete',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Supprimer la veille ${a.id}`,
      run: async (a) => ({ deleted: (await watch.delete(a.id)).query }),
    }),
  ];
}
