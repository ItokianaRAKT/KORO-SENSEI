# Validation — `refactor/cloud-architecture`

Date : 2026-12-21 13:48 EAT · base : `develop` (4122648)

## Commits

- `76267d3` build(lint): enforce awaited promises and keep SDKs out of the core
- `278db63` feat(runtime): answer each incoming Discord message once across processes
- `129eb77` feat(app): host-independent startup (DATABASE_URL, PERSONALITY_TEXT, /healthz)
- `0d2d8b4` feat(db): back up and restore PostgreSQL with pg_dump and pg_restore
- `0bcc71a` test(db): run services, migrations and backups against a real PostgreSQL server
- `2ae3bd6` refactor(db)!: move persistence to PostgreSQL with async services
- `e2078a6` docs(architecture): audit, ADRs and revised plan for the cloud-only foundation

## Vérifications

- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  37 passed | 1 skipped (38)
  - Tests  158 passed | 2 skipped (160)
- Migrations : 2 fichier(s) ; base vierge PGlite OK (38 tables) ; sans objet : develop utilisait encore SQLite et aucune donnée réelle n'existait ; nouvelle migration de base PostgreSQL
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  188 files changed, 8581 insertions(+), 29491 deletions(-)

## Portée

Correction d'architecture demandée le 21/12/2026. Voir `docs/architecture/audit-2026-12-21.md` et les ADR 0001 à 0005.

- La persistance passe de SQLite (fichier local, synchrone) à PostgreSQL (`pg`), avec PGlite en développement et en tests. Tous les services, outils IA et commandes Discord sont désormais asynchrones.
- Planificateur : bail, `claim_id` et historique `job_runs`. Outbox : bail sur `sending`. Le requeue aveugle au démarrage est supprimé.
- Inbox : messages privés Discord traités une seule fois entre processus.
- `DATABASE_URL`, `PERSONALITY_TEXT` et `/healthz` (`PORT`) sont facultatifs ; sauvegardes `pg_dump`/`pg_restore`.
- ESLint : promesses non attendues interdites ; SDK externes et pilotes de base interdits dans le cœur.
- Aucune fonctionnalité retirée. Le nombre de tests passe de 153 à 158, plus 2 tests sur un vrai serveur.

## Tests ajoutés
- Reprise d'un job abandonné après expiration du bail par un autre processus ; un job partagé entre deux planificateurs n'est exécuté qu'une fois ; historique des tentatives.
- Reprise d'une notification `sending` interrompue avec la même clé ; deux processus ne la livrent qu'une fois.
- Transactions ambiantes (rollback, savepoint) ; `detached` (régression « Transaction is closed », vérifiée en échec sans le correctif).
- Concordance des tables d'accents entre la migration SQL et TypeScript.
- `postgres.test.ts` : scénario de bout en bout (rappel, job, notification), recherche sans accents, réclamation unique, verrou de migration avec deux démarrages simultanés, `pg_dump`/`pg_restore`.

## Revue du diff
- Audit automatique (API du compilateur TypeScript) : aucune `Promise` utilisée comme valeur dans un gabarit, une propriété ou une comparaison. Le détecteur a été validé sur un cas planté.
- Aucune donnée réelle n'existait (pas de dossier `data/`) : pas de migration de données nécessaire.
- Serveur PostgreSQL utilisé : cluster jetable dans le scratchpad (port 55432, socket local). Le serveur PostgreSQL système de la machine n'a pas été touché.

## Limites connues
- Délai de reprise après crash : 10 min au plus pour un job, 2 min pour une notification.
- Doublon de notification possible hors de la fenêtre du nonce Discord en cas de crash pendant l'envoi.
- Activité continue sur la base (sondage toutes les 30 s au plus).
