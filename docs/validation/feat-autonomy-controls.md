# Validation — `feat/autonomy-controls`

Date : 2026-12-21 16:27 EAT · base : `develop` (3022e80)

## Commits

- `30c7ae0` feat(autonomy): suspend Kuro's initiatives and reset permission levels
- `678e534` feat(discord): /autonomie to view and set permission levels and pause initiatives

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  56 passed | 1 skipped (57)
  - Tests  214 passed | 2 skipped (216)
- Migrations : 6 fichier(s) ; base vierge PGlite OK (44 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  11 files changed, 229 insertions(+), 4 deletions(-)

## Portée

Branche 28 : réglages d'autonomie.

- `AutonomyService` : suspendre les initiatives de Koro (surveillance horaire, routines, bilans périodiques) pour une durée ou jusqu'à reprise. Les rappels et les veilles demandées continuent : ce ne sont pas des initiatives. Chaque suspension et reprise est auditée.
- Les niveaux d'autonomie se règlent par capacité (`auto`, `confirm`, `propose`) et prennent effet immédiatement. Le retour au niveau par défaut est possible (`PermissionService.reset`).
- Sécurité :
  - l'IA peut réduire son autonomie (`initiatives_pause`, automatique) ;
  - reprendre exige une confirmation (`initiatives_resume`) ;
  - aucun outil IA ne modifie les niveaux de permission : seul le propriétaire le fait, avec `/autonomie`.
- `/autonomie voir|niveau|defaut|pause|reprendre`. La pause des notifications existait déjà (`/notifications pause`) ; elle reste distincte.

## Tests ajoutés (3)
- Pause datée : cycles et briefing suspendus, rappel livré, fin automatique de la pause. Pause sans limite, puis reprise. Audit.
- Outils IA : pause automatique ; reprise en attente de confirmation.
- `/autonomie` :
  - affichage ;
  - changement de niveau effectif immédiatement (création d'agenda sans confirmation après passage en `auto`) ;
  - retour au niveau par défaut ; capacité inconnue refusée ;
  - pause et reprise.
