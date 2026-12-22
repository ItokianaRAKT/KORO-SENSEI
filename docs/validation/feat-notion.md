# Validation — `feat/notion`

Date : 2026-12-21 16:04 EAT · base : `develop` (7ec94e1)

## Commits

- `710400a` feat(notion): Notion API adapter (2025-09-03) behind a NotionPort
- `61b9869` feat(notion): optional Notion service, AI tools and /notion

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  50 passed | 1 skipped (51)
  - Tests  201 passed | 2 skipped (203)
- Migrations : 5 fichier(s) ; base vierge PGlite OK (43 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  12 files changed, 630 insertions(+), 5 deletions(-)

## Portée

Branche 25 : Notion, facultatif (ADR 0004).

- `NotionPort` et adaptateur `NotionApi` (REST, version `2025-09-03`, jeton d'intégration interne) :
  - recherche (pages et sources de données) ;
  - lecture de page : propriétés aplaties en texte, blocs de premier niveau paginés et plafonnés ;
  - schéma et interrogation de source de données (filtres d'égalité typés) ;
  - création de sous-page ou d'entrée, avec conversion typée des propriétés ;
  - modification de propriétés et ajout de texte.
- `NotionService` : Koro fonctionne sans Notion ; accepte les identifiants et les liens Notion.
- Outils IA : 4 lectures automatiques dont le résultat est balisé `<untrusted>`, 2 écritures soumises à confirmation.
- `/notion chercher|lire|noter` ; `/integrations etat` indique si Notion est configuré.
- Seules les ressources explicitement partagées avec l'intégration sont accessibles (garanti par Notion). Une ressource non partagée donne une erreur normalisée.

## Tests ajoutés (10)
- Adaptateur (transport factice) :
  - jeton et `Notion-Version` envoyés ;
  - recherche ; lecture paginée et aplatie ;
  - création d'entrée typée ;
  - propriétés inconnues, en lecture seule ou nombres invalides refusés avant toute écriture ;
  - filtres typés ; modification et ajout de texte ;
  - 404 (ressource non partagée) donnant une erreur claire.
- Service : liens Notion acceptés ; absence de jeton signalée.
- Outils : tentative d'injection balisée non fiable ; écriture en attente de confirmation sans appel réseau.
- `/notion` de bout en bout.

## Limites
- Aucun appel réel à Notion, faute de jeton : l'adaptateur suit la documentation de l'API 2025-09-03.
- Lecture limitée aux blocs de premier niveau.
