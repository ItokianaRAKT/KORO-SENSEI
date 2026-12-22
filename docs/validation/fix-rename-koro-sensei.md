# Validation — `fix/rename-koro-sensei`

Date : 2026-12-22 10:57 EAT · base : `develop` (facd607)

## Commits

- `d7d2a0a` fix: rename the project to Koro-sensei everywhere
- `1e94512` docs: update the README with the right name, commands, options and hosting

## Vérifications

- `pnpm verify` : OK (eslint, tsc, build)
  - Test Files  59 passed | 1 skipped (60)
  - Tests  224 passed | 2 skipped (226)
- Migrations : 7 fichiers ; base vierge OK (tests) ; copie de la base locale migrée en place : 11 entrées d'audit `kuro` → `koro`, 14 entrées `user` inchangées
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) : Tests  2 passed (2)

## Portée

Le projet s'appelle Koro-sensei : code, textes Discord, consigne de l'IA, tests, documentation et nom du paquet.

- **Journal d'audit** : l'acteur `kuro` devient `koro`, y compris pour les entrées existantes (migration 0006).
- **Google Tasks** : la liste dédiée s'appelle désormais « Koro-sensei ». Une liste déjà liée reste utilisée, car elle est retrouvée par son identifiant, mais elle garde son ancien nom. Renomme-la à la main : sans cela, une déconnexion puis reconnexion créerait une seconde liste.
- **Sauvegardes** : les fichiers s'appellent `koro-*.dump`. D'éventuels anciens `kuro-*.dump` restent restaurables, mais ne sont plus supprimés par la rotation.
- **Laissés tels quels** : le chemin réel du dossier dans `DESIGN.md` et le titre d'un ancien commit cité dans un rapport.
- **Discord** : relancer `pnpm register-commands` pour mettre à jour les descriptions des commandes.
