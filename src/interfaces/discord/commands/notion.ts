import { SlashCommandBuilder } from 'discord.js';
import type { SlashCommand } from './types.js';

export const notionCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('notion')
    .setDescription('Notion (pages partagées avec Koro)')
    .addSubcommand((s) =>
      s
        .setName('chercher')
        .setDescription('Chercher une page ou une base')
        .addStringOption((o) => o.setName('requete').setDescription('Texte').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('lire')
        .setDescription('Afficher une page')
        .addStringOption((o) => o.setName('id').setDescription('Identifiant ou lien').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('noter')
        .setDescription('Créer une sous-page')
        .addStringOption((o) => o.setName('parent').setDescription('Page parente (identifiant ou lien)').setRequired(true))
        .addStringOption((o) => o.setName('titre').setDescription('Titre').setRequired(true))
        .addStringOption((o) => o.setName('texte').setDescription('Contenu')),
    ),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    if (sub === 'lire') {
      const p = await s.notion.page(o.getString('id') ?? '');
      const props = Object.entries(p.properties).filter(([, v]) => v);
      const text = p.text.length > 1500 ? `${p.text.slice(0, 1500)}…` : p.text;
      return [`📄 **${p.title}**${p.url ? ` — <${p.url}>` : ''}`, ...props.map(([k, v]) => `• ${k} : ${v}`), '', text || '(page vide)', ...(p.truncated ? ['(contenu tronqué)'] : [])].join('\n');
    }
    if (sub === 'noter') {
      const r = await s.notion.create({ pageId: o.getString('parent') ?? '' }, { title: o.getString('titre') ?? '', text: o.getString('texte') ?? undefined });
      return `📝 Page créée : ${r.title}${r.url ? ` — <${r.url}>` : ''}`;
    }
    const found = await s.notion.search(o.getString('requete') ?? '');
    return found.length ? found.map((r) => `${r.kind === 'page' ? '📄' : '🗃️'} ${r.title} \`${r.id}\``).join('\n') : 'Rien trouvé (la page est-elle partagée avec l’intégration Koro ?).';
  },
};
