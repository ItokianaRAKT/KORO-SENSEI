# Validation — `feat/job-scheduler`

Date : 2026-12-21 10:38 EAT · base : `develop` (aa98ac5)

## Commits

- `5e29174` feat(jobs): add wall-clock recurrence rules in the owner's timezone
- `6e27ae5` feat(jobs): add persistent jobs table with dedupe key
- `1beffdd` feat(jobs): add single-timer scheduler with claim, retries and crash recovery
- `0ced6c3` feat(app): start and stop the scheduler with the bot

## Vérifications

- Tests ciblés (`src/runtime`) :
  - Test Files  1 passed (1)
  - Tests  14 passed (14)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  9 passed (9)
  - Tests  58 passed (58)
- Migrations : 5 fichier(s) ; base vierge OK (10 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  10 files changed, 1040 insertions(+)

## Périmètre

Récurrences exprimées en heure murale du propriétaire (`daily`, `weekly`, `hourly` avec fenêtre, `interval`), table `jobs` persistante, `Scheduler` à minuterie unique : réservation atomique, reprises avec délai croissant, récupération après crash, rattrapage après arrêt, `dedupe_key`, `ensureRecurring` pour les tâches configurables, annulation, démarrage et arrêt avec le bot.

## Vérification préalable de l'horloge

`timedatectl` : NTP synchronisé, heure UTC et heure locale cohérentes (EAT, +03:00), RTC en UTC. Le planificateur ne lit jamais l'heure locale du système : il passe par le `Clock` injecté et `TimeZone` (luxon, fuseau configuré). Rappel : une conversion de fuseau ne corrige pas une horloge système fausse. Un NTP actif est un prérequis documenté.

## Décisions

- **Exécution « au moins une fois ».** Une tâche est réservée (`pending → running`) avant exécution. Si le processus meurt pendant l'exécution, elle est remise en file au démarrage suivant. Les gestionnaires doivent donc être idempotents ; les notifications le sont via l'outbox (branche suivante).
- **Rattrapage.** Une tâche récurrente qui a manqué plusieurs occurrences s'exécute **une seule fois**, puis reprend à l'occurrence suivante après « maintenant ». Le gestionnaire reçoit `lateByMs` et décide si une exécution tardive a encore un sens (ex. pas de briefing de 07:00 à 15:00).
- Une tâche récurrente n'est jamais perdue : après épuisement des tentatives, elle passe à l'occurrence suivante.
- Minuterie unique, plafonnée à 30 s : elle tient compte d'un changement d'heure système ou d'une tâche insérée par ailleurs.
- Deux `tick()` simultanés partagent le même passage : pas de double exécution dans le processus.

## Cas couverts

Fenêtre horaire 07:00–23:00 (17 créneaux exactement, simulation d'une journée par pas de 5 min) ; hebdomadaire ; borne exacte ; exécution unique d'une tâche ponctuelle (ticks concurrents) ; dédoublonnage ; rattrapage après 3 jours d'arrêt ; crash pendant l'exécution puis redémarrage avec un nouveau planificateur sur la même base ; reprises et échec définitif ; tâche récurrente toujours relancée ; gestionnaire absent ; `ensureRecurring` idempotent et mis à jour ; annulation ; minuterie réelle.

## Limites connues

- Mono-processus : deux instances du bot sur la même base ne sont pas prises en charge (la réservation atomique évite la double exécution d'une tâche, mais pas les doublons d'envoi Discord ; voir la branche notifications).
