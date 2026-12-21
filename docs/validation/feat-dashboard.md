# Validation — `feat/dashboard`

Date : 2026-12-21 16:32 EAT · base : `develop` (1113b1d)

## Commits

- `7abcdd5` feat(dashboard): read-only overview across modules, integrations and health
- `9838700` feat(discord): /dashboard

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  57 passed | 1 skipped (58)
  - Tests  216 passed | 2 skipped (218)
- Migrations : 6 fichier(s) ; base vierge PGlite OK (44 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  5 files changed, 209 insertions(+), 1 deletion(-)

## Portée

Branche 29 : tableau de bord, limité à `/dashboard` (aucun tableau de bord web, conformément au cadrage).

- `DashboardService`, en lecture seule, agrège :
  - la journée : tâches en retard et à rendre, habitudes faites sur dues, prochain rappel, prochain événement de l'agenda ;
  - les objectifs : avancement ;
  - les projets : actifs et à l'arrêt depuis plus de 7 jours ;
  - l'IA : appels, jetons, erreurs et budget restant du jour ;
  - le système : initiatives, pause des notifications, état de Google et de Notion, dernier cycle de surveillance, jobs en échec et erreurs sur 24 h.
- Dégradation sans échec : un agenda indisponible est affiché comme tel.

## Tests ajoutés (2)
- Contenu exact de `/dashboard` sur une journée réaliste.
- Agenda en panne et job en échec signalés.
