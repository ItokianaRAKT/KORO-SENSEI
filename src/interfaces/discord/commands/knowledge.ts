import { SlashCommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { knowledgeTypes, type KnowledgeType } from '../../../modules/knowledge/schema.js';
import type { KnowledgeItem } from '../../../modules/knowledge/service.js';
import type { SlashCommand } from './types.js';

const typeLabels: Record<KnowledgeType, string> = {
  note: 'Note',
  idea: 'Idée',
  concept: 'Concept',
  resource: 'Ressource',
  link: 'Lien',
  summary: 'Résumé',
};
const typeChoices = knowledgeTypes.map((t) => ({ name: typeLabels[t], value: t }));
const line = (i: KnowledgeItem) =>
  `\`${shortId(i.id)}\` · ${typeLabels[i.type]} · **${i.title}**${i.tags.length ? ' ' + i.tags.map((t) => `#${t}`).join(' ') : ''}`;

export const knowledgeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('connaissances')
    .setDescription('Bibliothèque de connaissances')
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Ajouter un élément')
        .addStringOption((o) => o.setName('titre').setDescription('Titre').setRequired(true))
        .addStringOption((o) => o.setName('type').setDescription('Type').addChoices(...typeChoices))
        .addStringOption((o) => o.setName('contenu').setDescription('Contenu'))
        .addStringOption((o) => o.setName('url').setDescription('Lien'))
        .addStringOption((o) => o.setName('tags').setDescription('Tags séparés par des virgules'))
        .addStringOption((o) => o.setName('categorie').setDescription('Catégorie')),
    )
    .addSubcommand((s) =>
      s
        .setName('chercher')
        .setDescription('Recherche plein texte et sémantique')
        .addStringOption((o) => o.setName('requete').setDescription('Recherche').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('liste')
        .setDescription('Lister')
        .addStringOption((o) => o.setName('type').setDescription('Type').addChoices(...typeChoices))
        .addStringOption((o) => o.setName('tag').setDescription('Tag')),
    )
    .addSubcommand((s) =>
      s
        .setName('voir')
        .setDescription('Afficher un élément')
        .addStringOption((o) => o.setName('id').setDescription('Identifiant').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('supprimer')
        .setDescription('Supprimer un élément')
        .addStringOption((o) => o.setName('id').setDescription('Identifiant').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('tags').setDescription('Tags utilisés')),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    if (sub === 'ajouter') {
      const i = await s.knowledge.add({
        title: o.getString('titre') ?? '',
        type: (o.getString('type') ?? (o.getString('url') ? 'link' : 'note')) as KnowledgeType,
        body: o.getString('contenu') ?? undefined,
        url: o.getString('url') ?? undefined,
        category: o.getString('categorie') ?? undefined,
        tags: (o.getString('tags') ?? '').split(','),
      });
      return `Ajouté : ${line(i)}`;
    }
    if (sub === 'chercher') {
      const found = await s.knowledge.search(o.getString('requete') ?? '');
      return found.length ? found.map(line).join('\n') : 'Rien trouvé.';
    }
    if (sub === 'voir') {
      const i = await s.knowledge.get(o.getString('id') ?? '');
      return [line(i), i.url ?? '', i.category ? `Catégorie : ${i.category}` : '', '', i.body].filter((x, n) => x || n === 3).join('\n').trim();
    }
    if (sub === 'supprimer') return `Supprimé : ${(await s.knowledge.delete(o.getString('id') ?? '')).title}`;
    if (sub === 'tags') {
      const t = await s.knowledge.allTags();
      return t.length ? t.map((x) => `#${x.name} (${x.count})`).join(' · ') : 'Aucun tag.';
    }
    const list = await s.knowledge.list({ type: (o.getString('type') ?? undefined) as KnowledgeType | undefined, tag: o.getString('tag') ?? undefined });
    return list.length ? list.slice(0, 30).map(line).join('\n') : 'Bibliothèque vide pour ce filtre.';
  },
};
