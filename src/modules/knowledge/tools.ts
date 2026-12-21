import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { shortId } from '../../core/ids.js';
import { knowledgeTypes } from './schema.js';
import type { KnowledgeItem, KnowledgeService } from './service.js';

const brief = (i: KnowledgeItem) => ({
  id: shortId(i.id),
  type: i.type,
  title: i.title,
  excerpt: i.body.slice(0, 300),
  url: i.url,
  tags: i.tags,
});

export function knowledgeTools(knowledge: KnowledgeService) {
  return [
    defineTool({
      name: 'knowledge_add',
      description: 'Ajoute une note, idée, concept, ressource, lien ou résumé à la bibliothèque de connaissances.',
      capability: 'knowledge.write',
      defaultLevel: 'auto',
      schema: z.object({
        type: z.enum(knowledgeTypes),
        title: z.string(),
        body: z.string().optional(),
        url: z.string().optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional(),
      }),
      summary: (a) => `Ajouter « ${a.title} » à la bibliothèque`,
      run: async (a) => brief(await knowledge.add(a)),
    }),
    defineTool({
      name: 'knowledge_search',
      description: 'Recherche plein texte et sémantique dans la bibliothèque de connaissances.',
      capability: 'knowledge.read',
      defaultLevel: 'auto',
      schema: z.object({ query: z.string() }),
      summary: (a) => `Chercher « ${a.query} » dans la bibliothèque`,
      run: async (a) => (await knowledge.search(a.query)).map(brief),
    }),
    defineTool({
      name: 'knowledge_get',
      description: 'Lit un élément complet de la bibliothèque.',
      capability: 'knowledge.read',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Lire l’élément ${a.id}`,
      run: async (a) => {
        const i = await knowledge.get(a.id);
        return { ...brief(i), body: i.body, category: i.category };
      },
    }),
    defineTool({
      name: 'knowledge_delete',
      description: 'Supprime un élément de la bibliothèque.',
      capability: 'knowledge.delete',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Supprimer l’élément ${a.id} de la bibliothèque`,
      run: async (a) => ({ deleted: (await knowledge.delete(a.id)).title }),
    }),
  ];
}
