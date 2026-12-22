import { SlashCommandBuilder } from 'discord.js';
import { shortId } from '../../../core/ids.js';
import { memoryKinds, type MemoryKind } from '../../../modules/memory/schema.js';
import type { Memory } from '../../../modules/memory/service.js';
import type { SlashCommand } from './types.js';

const kindLabels: Record<MemoryKind, string> = {
  profile: 'Profil',
  preference: 'Préférence',
  ambition: 'Ambition',
  event: 'Événement',
  skill: 'Compétence',
  difficulty: 'Difficulté',
  project_info: 'Projet',
  other: 'Autre',
};
const kindChoices = memoryKinds.map((k) => ({ name: kindLabels[k], value: k }));
const line = (m: Memory) => `\`${shortId(m.id)}\` ${'★'.repeat(m.importance)} · ${kindLabels[m.kind]} · ${m.content}`;

export const memoryCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('memoire')
    .setDescription('Ce que Koro-sensei sait de toi')
    .addSubcommand((s) =>
      s
        .setName('liste')
        .setDescription('Lister les souvenirs')
        .addStringOption((o) => o.setName('type').setDescription('Filtrer par type').addChoices(...kindChoices)),
    )
    .addSubcommand((s) =>
      s
        .setName('chercher')
        .setDescription('Recherche (sémantique si disponible)')
        .addStringOption((o) => o.setName('requete').setDescription('Ce que tu cherches').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription('Ajouter un souvenir')
        .addStringOption((o) => o.setName('texte').setDescription('Le fait à retenir').setRequired(true))
        .addStringOption((o) => o.setName('type').setDescription('Type').addChoices(...kindChoices))
        .addIntegerOption((o) => o.setName('importance').setDescription('1 à 5').setMinValue(1).setMaxValue(5)),
    )
    .addSubcommand((s) =>
      s
        .setName('oublier')
        .setDescription('Supprimer un souvenir')
        .addStringOption((o) => o.setName('id').setDescription('Identifiant').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('auto')
        .setDescription('Activer/désactiver la mémorisation automatique')
        .addBooleanOption((o) => o.setName('actif').setDescription('Activer').setRequired(true)),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    if (sub === 'chercher') {
      const found = await s.memory.search(o.getString('requete') ?? '');
      return found.length ? found.map(line).join('\n') : 'Aucun souvenir correspondant.';
    }
    if (sub === 'ajouter') {
      const { memory, duplicate } = await s.memory.remember({
        content: o.getString('texte') ?? '',
        kind: (o.getString('type') ?? 'other') as MemoryKind,
        importance: o.getInteger('importance') ?? 3,
        source: 'explicit',
      });
      return duplicate ? `Déjà connu : ${line(memory)}` : `Retenu : ${line(memory)}`;
    }
    if (sub === 'oublier') return `Oublié : ${(await s.memory.forget(o.getString('id') ?? '')).content}`;
    if (sub === 'auto') {
      await s.memory.setAutoExtract(o.getBoolean('actif') ?? true);
      return `Mémorisation automatique ${await s.memory.isAutoExtractEnabled() ? 'activée' : 'désactivée'}.`;
    }
    const list = await s.memory.list((o.getString('type') ?? undefined) as MemoryKind | undefined);
    const auto = await s.memory.isAutoExtractEnabled() ? '' : '\n_(mémorisation automatique désactivée)_';
    return list.length ? list.slice(0, 40).map(line).join('\n') + auto : `Aucun souvenir.${auto}`;
  },
};
