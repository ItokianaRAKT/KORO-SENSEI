# Validation — `feat/google-tasks`

Date : 2026-12-21 15:57 EAT · base : `develop` (175328b)

## Commits

- `6b10c5e` feat(tasks): Google Tasks adapter behind a TaskListPort
- `9258a8f` feat(tasks): reconcile internal tasks with a dedicated Google Tasks list

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  47 passed | 1 skipped (48)
  - Tests  191 passed | 2 skipped (193)
- Migrations : 5 fichier(s) ; base vierge PGlite OK (43 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  16 files changed, 3933 insertions(+), 3 deletions(-)

## Portée

Branche 24 : Google Tasks (ADR 0004).

- `TaskListPort` et adaptateur `GoogleTasks` :
  - liste dédiée « Kuro-sensei » (trouvée ou créée) ;
  - lecture des changements avec `updatedMin`, y compris les tâches terminées, masquées ou supprimées ;
  - création, modification, terminaison, réouverture et suppression ; pagination.
- `TaskSyncService` :
  - réconciliation dans les deux sens, les tâches internes restant la source de vérité ;
  - table `external_links` (identifiants et horodatages des deux côtés) ;
  - curseur avec 5 min de recouvrement ;
  - la modification la plus récente gagne en cas de changement des deux côtés ;
  - rapprochement par titre après une remise à zéro (pas de doublon) ;
  - refus métier (sous-tâches ouvertes) signalés dans le compte rendu.
- Synchronisation périodique toutes les 10 min (job persistant, donc multi-processus sûr) et `/integrations synchroniser`. La déconnexion efface la correspondance.

## Tests ajoutés (8)
- Export unique des tâches ouvertes, puis seulement des changements ; terminaison propagée.
- Changements faits dans Google : modification, terminaison, réouverture, suppression, nouvelle tâche. L'heure d'échéance est conservée et la tâche importée n'est pas renvoyée.
- Conflits : le côté le plus récent gagne, dans les deux sens.
- Annulation interne propagée en suppression ; terminaison refusée signalée.
- Non connecté : aucune action. Après remise à zéro : pas de doublon.
- Adaptateur (transport factice) : liste trouvée ou créée, paramètres de lecture, corps d'écriture (`due` et `completed` remis à `null`).
- `/integrations synchroniser`.

## Limites
- Aucun appel réel à Google, faute d'identifiants.
- Sous-tâches exportées à plat.
- Le rapprochement après remise à zéro se fait par titre exact.
