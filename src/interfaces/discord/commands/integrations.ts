import { SlashCommandBuilder } from 'discord.js';
import type { SlashCommand } from './types.js';

export const integrationsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('integrations')
    .setDescription('Google Agenda, Google Tasks et Notion')
    .addSubcommand((s) => s.setName('etat').setDescription('État des intégrations'))
    .addSubcommand((s) => s.setName('connecter-google').setDescription('Autoriser Koro sur Google Agenda et Google Tasks'))
    .addSubcommand((s) =>
      s
        .setName('code')
        .setDescription('Terminer la connexion Google')
        .addStringOption((o) => o.setName('adresse').setDescription('Adresse de la page de redirection (contient code=)').setRequired(true)),
    )
    .addSubcommand((s) => s.setName('synchroniser').setDescription('Synchroniser maintenant les tâches avec Google Tasks'))
    .addSubcommand((s) => s.setName('deconnecter-google').setDescription('Révoquer l’accès de Koro à Google')),
  async run(o, s) {
    const sub = o.getSubcommand(false);
    if (sub === 'connecter-google') {
      const url = await s.google.start();
      return [
        '🔐 **Connexion Google** (valable 15 min)',
        `1. Ouvre ce lien et accepte : ${url}`,
        '2. Ton navigateur arrive ensuite sur une page qui ne se charge pas : c’est normal.',
        '3. Copie l’adresse complète de cette page et envoie `/integrations code adresse:<adresse>`.',
      ].join('\n');
    }
    if (sub === 'code') {
      const st = await s.google.complete(o.getString('adresse') ?? '');
      return `✅ Google connecté.${st.error ? ` ⚠️ ${st.error}` : ''}`;
    }
    if (sub === 'synchroniser') {
      const r = await s.taskSync.sync();
      if (!r) return 'Google Tasks n’est pas connecté : `/integrations connecter-google`.';
      return [
        `🔄 Google Tasks synchronisé (liste « Koro-sensei ») : ${r.pulled.created} importée(s), ${r.pulled.updated + r.pulled.closed} mise(s) à jour depuis Google, ${r.pushed.created} envoyée(s), ${r.pushed.updated + r.pushed.removed} mise(s) à jour vers Google.`,
        ...r.skipped.map((x) => `⚠️ ${x}`),
      ].join('\n');
    }
    if (sub === 'deconnecter-google') {
      const st = await s.google.status();
      if (!st.connected && !st.error) return 'Google n’est pas connecté.';
      await s.taskSync.reset(); // a later connection may target another account
      return (await s.google.disconnect()) ? '🔌 Google déconnecté et accès révoqué.' : '🔌 Identifiants supprimés (révocation non confirmée par Google : vérifie dans ton compte Google).';
    }
    const g = await s.google.status();
    const google = !g.configured
      ? '⚪ non configuré (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ENCRYPTION_KEY)'
      : g.connected
        ? `🟢 connecté depuis ${s.tz.format(new Date(g.connectedAt as string))}`
        : g.error
          ? `🔴 ${g.error} : \`/integrations connecter-google\``
          : '⚪ non connecté : `/integrations connecter-google`';
    const notion = s.notion.configured() ? '🟢 jeton configuré (seules les pages partagées avec l’intégration sont visibles)' : '⚪ non configuré (NOTION_TOKEN, facultatif)';
    return [`**Google Agenda / Tasks** : ${google}`, `**Notion** : ${notion}`].join('\n');
  },
};
