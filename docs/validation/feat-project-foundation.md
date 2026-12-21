# Validation — `feat/project-foundation`

Date : 2026-12-21 10:26 EAT · base : `develop` (2cfb6c7)

## Commits

- `212143e` chore: set up TypeScript, ESLint, Vitest and verify pipeline
- `384e09b` feat(core): add config, logger, errors, clock and timezone helpers
- `095af71` feat(db): add SQLite client, migrations, settings and backup/restore
- `3c93a02` feat(app): add entry point and migrate/backup/restore scripts

## Vérifications

- Tests ciblés (`src/core`) :
  - Test Files  2 passed (2)
  - Tests  12 passed (12)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  3 passed (3)
  - Tests  15 passed (15)
- Migrations : 1 fichier(s) ; base vierge OK (2 tables) ; n/a (no previous database on develop)
- Diff `develop...HEAD` relu :  32 files changed, 3228 insertions(+)

## Périmètre

TypeScript strict (NodeNext), ESLint (règle interdisant `discord.js` et `interfaces/` dans le cœur), Vitest, configuration Zod + `.env.example`, logger pino, erreurs, `Clock` injectable (`systemClock`, `FakeClock`), `TimeZone` (toutes les conversions horaires centralisées), SQLite (better-sqlite3 + Drizzle, WAL, clés étrangères), migrations générées, `settings`, sauvegarde en ligne avec rotation, restauration avec contrôle d'intégrité.

## Décisions

- **Fuseau : `Indian/Antananarivo`.** `Africa/Antananarivo` n'existe pas dans la base IANA : ICU le rejette et `TZ=Africa/Antananarivo` retombe silencieusement sur UTC, ce qui explique l'écart de 3 h noté dans DESIGN.md. La config refuse désormais tout fuseau invalide avec un message explicite.
- Horloge système vérifiée : NTP synchronisé, heure locale EAT = UTC+3, cohérente.
- TypeScript fixé en 6.0 : typescript-eslint ne prend pas encore TS 7 en charge.
- Identifiants : `crypto.randomUUID()` (stdlib) au lieu d'ULID ; le tri se fait par `created_at`.
- `.env` chargé par `process.loadEnvFile` (Node ≥ 22), sans dépendance dotenv.

## Cas couverts

Config par défaut sans clé, valeurs vides, fuseau invalide, `requireKeys` ; conversions UTC↔local (07:00, 23:00, minuit local, DST pour un fuseau européen) ; migration vierge et réouverture idempotente ; settings JSON ; sauvegarde, rotation, restauration avec conservation de la base précédente.

## Limites connues

- La restauration exige que le bot soit arrêté (documenté dans le script).
