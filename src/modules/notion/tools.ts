import { z } from 'zod';
import { defineTool } from '../../ai/tools.js';
import { wrapUntrusted } from '../../research/types.js';
import type { NotionService } from './service.js';

/** Everything read from Notion reaches the AI as untrusted data. */
const untrusted = (data: unknown) => ({ data: wrapUntrusted(JSON.stringify(data)) });
const props = z.record(z.string(), z.string()).optional().describe('Nom de propriété → valeur texte (listes séparées par des virgules, dates ISO, true/false)');

export function notionTools(notion: NotionService) {
  return [
    defineTool({
      name: 'notion_search',
      description: 'Cherche dans les pages et sources de données Notion partagées avec Koro.',
      capability: 'notion.read',
      defaultLevel: 'auto',
      schema: z.object({ query: z.string(), kind: z.enum(['page', 'data_source']).optional(), limit: z.number().int().min(1).max(50).optional() }),
      summary: (a) => `Chercher « ${a.query} » dans Notion`,
      run: async (a) => untrusted(await notion.search(a.query, a.kind, a.limit)),
    }),
    defineTool({
      name: 'notion_read_page',
      description: 'Lit une page Notion : propriétés et contenu (texte du premier niveau).',
      capability: 'notion.read',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string().describe('Identifiant ou lien Notion') }),
      summary: (a) => `Lire la page Notion ${a.id}`,
      run: async (a) => untrusted(await notion.page(a.id)),
    }),
    defineTool({
      name: 'notion_describe_source',
      description: 'Schéma d’une source de données Notion (propriétés, types, options).',
      capability: 'notion.read',
      defaultLevel: 'auto',
      schema: z.object({ id: z.string() }),
      summary: (a) => `Lire le schéma Notion ${a.id}`,
      run: async (a) => untrusted(await notion.dataSource(a.id)),
    }),
    defineTool({
      name: 'notion_query',
      description: 'Entrées d’une source de données Notion, filtrées par égalité de propriétés.',
      capability: 'notion.read',
      defaultLevel: 'auto',
      schema: z.object({ dataSourceId: z.string(), where: props, limit: z.number().int().min(1).max(100).optional() }),
      summary: (a) => `Interroger la source Notion ${a.dataSourceId}`,
      run: async (a) => untrusted(await notion.query(a.dataSourceId, a.where, a.limit)),
    }),
    defineTool({
      name: 'notion_create_page',
      description: 'Crée une page Notion : sous une page (titre + texte) ou comme entrée d’une source de données (titre, propriétés, texte).',
      capability: 'notion.write',
      defaultLevel: 'confirm',
      schema: z.object({ parentPageId: z.string().optional(), dataSourceId: z.string().optional(), title: z.string(), properties: props, text: z.string().optional() }),
      summary: (a) => `Créer la page Notion « ${a.title} »`,
      run: async (a) => {
        const parent = a.dataSourceId ? { dataSourceId: a.dataSourceId } : a.parentPageId ? { pageId: a.parentPageId } : undefined;
        if (!parent) return { error: 'parentPageId ou dataSourceId requis' };
        return await notion.create(parent, { title: a.title, properties: a.properties, text: a.text });
      },
    }),
    defineTool({
      name: 'notion_update_page',
      description: 'Modifie les propriétés d’une page ou d’une entrée Notion, ou ajoute du texte à la fin.',
      capability: 'notion.write',
      defaultLevel: 'confirm',
      schema: z.object({ id: z.string(), properties: props, appendText: z.string().optional() }),
      summary: (a) => `Modifier la page Notion ${a.id}`,
      run: async (a) => notion.update(a.id, { properties: a.properties, appendText: a.appendText }),
    }),
  ];
}
