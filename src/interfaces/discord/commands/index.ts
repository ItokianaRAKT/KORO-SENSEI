import { SlashCommandBuilder } from 'discord.js';
import { autonomyCommand } from './autonomy.js';
import { calendarCommand } from './calendar.js';
import { dashboardCommand } from './dashboard.js';
import { challengesCommand } from './challenges.js';
import { commitmentsCommand } from './commitments.js';
import { decisionsCommand } from './decisions.js';
import { goalsCommand } from './goals.js';
import { habitsCommand } from './habits.js';
import { integrationsCommand } from './integrations.js';
import { knowledgeCommand } from './knowledge.js';
import { learningCommand } from './learning.js';
import { memoryCommand } from './memory.js';
import { notificationsCommand } from './notifications.js';
import { notionCommand } from './notion.js';
import { planningCommand } from './planning.js';
import { projectsCommand } from './projects.js';
import { remindersCommand } from './reminders.js';
import { researchCommand } from './research.js';
import { resetCommand } from './reset.js';
import { reviewsCommand } from './reviews.js';
import { routinesCommand } from './routines.js';
import { tasksCommand } from './tasks.js';
import { watchCommand } from './watch.js';
import type { SlashCommand } from './types.js';

const helpCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName('help').setDescription('Lister les commandes de Koro-sensei'),
  run: async () =>
    [
      '**Koro-sensei** — écris-moi en message privé, ou utilise :',
      ...commands.map((c) => `• \`/${c.data.name}\` — ${c.data.description}`),
    ].join('\n'),
};

export const commands: SlashCommand[] = [helpCommand, resetCommand, notificationsCommand, remindersCommand, memoryCommand, knowledgeCommand, projectsCommand, goalsCommand, tasksCommand, habitsCommand, commitmentsCommand, planningCommand, learningCommand, challengesCommand, researchCommand, watchCommand, decisionsCommand, calendarCommand, notionCommand, routinesCommand, reviewsCommand, autonomyCommand, dashboardCommand, integrationsCommand];
