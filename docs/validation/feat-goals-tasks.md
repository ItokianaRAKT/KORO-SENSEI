# Validation — `feat/goals-tasks`

Date : 2026-12-21 10:56 EAT · base : `develop` (9d2a016)

## Commits

- `1139504` feat(goals,tasks): add goals and tasks tables
- `2e4464a` feat(goals,tasks): add goal and task services with subtasks, progress and AI tools
- `79856a2` feat(discord): add /objectifs and /taches commands

## Vérifications

- Tests ciblés (`src/modules/tasks src/interfaces/discord/commands/tasks`) :
  - Test Files  2 passed (2)
  - Tests  6 passed (6)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  21 passed (21)
  - Tests  106 passed (106)
- Migrations : 12 fichier(s) ; base vierge OK (27 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  16 files changed, 2256 insertions(+), 1 deletion(-)

## Périmètre

Objectifs (horizon court / moyen / long terme, statut en cours / atteint / abandonné, échéance, projet lié) et tâches (sous-tâches, liens vers un projet ou un objectif, priorité, statut à faire / en cours / faite / annulée, échéance, estimation en minutes). Progression d'un objectif = tâches liées terminées / tâches non annulées. Outils IA (`goal_create`, `goal_list`, `goal_update`, `task_create`, `task_list`, `task_update`) et commandes `/objectifs creer|liste|statut` et `/taches ajouter|liste (aujourd'hui, en retard, toutes, par projet)|faite|commencer|annuler`.

## Décisions

- Une sous-tâche hérite du projet, de l'objectif et de la priorité de sa tâche parente, sauf indication contraire.
- Une tâche parente ne peut pas être terminée tant qu'une sous-tâche est ouverte : un message liste les sous-tâches concernées.
- Une tâche liée à un projet met à jour son activité et son historique (création, fin, annulation).
- Clés étrangères : `ON DELETE SET NULL` vers projets et objectifs, `CASCADE` pour les sous-tâches.
- Tri : échéance, puis priorité ; les tâches sans date viennent en dernier.

## Cas couverts

Héritage des sous-tâches, blocage de la tâche parente, progression de l'objectif, historique du projet ; tri et filtres d'échéance, annulation ; références invalides et validations ; objectifs triés par horizon, objectif atteint ; scénario IA (créer une tâche liée, la terminer, lire la progression) ; commandes de bout en bout.

## Limites connues

Aucune.
