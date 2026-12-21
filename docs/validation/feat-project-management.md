# Validation — `feat/project-management`

Date : 2026-12-21 10:53 EAT · base : `develop` (84eb04c)

## Commits

- `0725a4c` feat(core): parse due dates as end of local day
- `c95714a` feat(projects): add projects, steps, notes and events tables
- `8288c5a` feat(projects): add project service with progress and history, and AI tools
- `4cb71d0` feat(discord): add /projets command

## Vérifications

- Tests ciblés (`src/modules/projects src/interfaces/discord/commands/projects`) :
  - Test Files  2 passed (2)
  - Tests  4 passed (4)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  19 passed (19)
  - Tests  100 passed (100)
- Migrations : 11 fichier(s) ; base vierge OK (25 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  14 files changed, 1940 insertions(+), 1 deletion(-)

## Périmètre

Projets (titre, description, statut actif / en pause / archivé / terminé, priorité, échéance, dernière activité), étapes numérotées avec avancement en %, notes, historique d'événements, outils IA (`project_create` avec étapes initiales, `project_list`, `project_get`, `project_update`, `project_add_step`, `project_complete_step`, `project_add_note`) et commande `/projets creer|liste|voir|etape|valider|note|statut`. Ajout transverse : `TimeZone.parseDue` (une date seule = fin de journée locale) et `formatDate`.

## Décisions

- Pas de suppression de projet : on l'archive (réversible). Tous les outils sont donc en `auto`.
- L'historique ne note que les changements réels (une mise à jour sans différence n'écrit rien).
- `touch(projectId, …)` est exposé pour que d'autres modules (tâches liées) mettent à jour l'activité et l'historique. La surveillance proactive s'appuiera sur `last_activity_at`.
- Tri : priorité, puis échéance.

## Cas couverts

Étapes, avancement, notes, ordre de l'historique, dernière activité ; étape déjà faite ou introuvable ; mises à jour sans effet non journalisées ; changement de statut et d'échéance ; tri et filtre par statut ; titre vide ; création avec étapes par l'IA puis relecture ; commande complète.

## Limites connues

Aucune.
