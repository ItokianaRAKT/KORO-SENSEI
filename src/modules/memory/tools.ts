import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { shortId } from '../../core/ids.js';
import { memoryKinds } from './schema.js';
import type { MemoryService } from './service.js';

export function memoryTools(service: MemoryService) {
  return [
    defineTool({
      name: 'memory_remember',
      description:
        'Mémorise un fait durable sur le propriétaire (quand il le demande ou le révèle clairement). Utilise replaces pour corriger un souvenir existant.',
      capability: 'memory.write',
      defaultLevel: 'auto',
      schema: z.object({
        kind: z.enum(memoryKinds),
        content: z.string().describe('Phrase autonome à la troisième personne'),
        importance: z.number().int().min(1).max(5),
        replaces: z.string().optional().describe('Identifiant du souvenir remplacé'),
      }),
      summary: (a) => `Mémoriser : ${a.content}`,
      run: async (a) => {
        const { memory, duplicate } = await service.remember({ ...a, source: 'explicit' });
        return { id: shortId(memory.id), duplicate };
      },
    }),
    defineTool({
      name: 'memory_search',
      description: 'Cherche dans les souvenirs sur le propriétaire.',
      capability: 'memory.read',
      defaultLevel: 'auto',
      schema: z.object({ query: z.string() }),
      summary: (a) => `Chercher dans la mémoire : ${a.query}`,
      run: async (a) =>
        (await service.search(a.query)).map((m) => ({ id: shortId(m.id), kind: m.kind, content: m.content, importance: m.importance })),
    }),
    defineTool({
      name: 'memory_forget',
      description: 'Oublie un souvenir (le propriétaire le demande explicitement).',
      capability: 'memory.delete',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Oublier le souvenir ${a.id}`,
      run: async (a) => ({ forgotten: (await service.forget(a.id)).content }),
    }),
  ];
}
