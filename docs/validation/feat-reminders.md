# Validation — `feat/reminders`

Date : 2026-12-21 10:44 EAT · base : `develop` (0d6703c)

## Commits

- `4f62e19` feat(jobs): add reschedule to re-arm a job under the same dedupe key
- `f97105e` feat(core): parse owner-friendly dates and short id prefixes
- `345b3bc` feat(reminders): add one-shot and recurring reminders with late catch-up
- `9961b66` feat(reminders): expose reminder tools to the AI
- `118cbd7` feat(discord): add /rappels and audit every owner command

## Vérifications

- Tests ciblés (`src/modules/reminders src/interfaces/discord/commands`) :
  - Test Files  3 passed (3)
  - Tests  11 passed (11)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  13 passed (13)
  - Tests  78 passed (78)
- Migrations : 7 fichier(s) ; base vierge OK (12 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  21 files changed, 1250 insertions(+), 9 deletions(-)

## Périmètre

Module `reminders` : rappels ponctuels et récurrents (quotidien, jours de semaine, hebdomadaire, ancrés sur l'heure locale), pause, reprise, suppression, rattrapage des rappels manqués, outils IA (`reminder_create`, `reminder_list`, `reminder_delete`) et commande `/rappels ajouter|liste|pause|reprendre|supprimer`. Ajouts transverses : `Scheduler.reschedule`, `TimeZone.parseWhen` (`2026-12-24T18:00`, `18:00`, `7h30`, `+30m`, `+2h`, `+1j`), identifiants courts (8 caractères, préfixe accepté), audit de chaque commande slash du propriétaire.

## Décisions

- Un rappel = une ligne `reminders` + une tâche `reminder:<id>` (la récurrence est portée par la tâche).
- **Idempotence.** Chaque déclenchement crée une notification de clé `reminder:<id>:<occurrence ISO>`. Une ré-exécution de la même occurrence après un crash ne notifie pas deux fois (testé).
- **Rattrapage.** Un rappel manqué pendant un arrêt est envoyé au redémarrage, avec la mention « prévu … — envoyé en retard après une interruption » s'il a plus de 5 min de retard. Un rappel récurrent qui a manqué plusieurs occurrences n'est envoyé qu'une fois.
- Un rappel ponctuel repris après son échéance (pause pendant l'heure prévue) est envoyé immédiatement plutôt que jamais.
- Niveaux par défaut : créer et lister = `auto`, supprimer = `confirm`.
- Les erreurs de date sont des `UserError` : le message est montré tel quel au propriétaire.

## Cas couverts

Rappel ponctuel exact (pas avant, une seule fois, puis `done`) ; date passée et message vide ; quotidien sur 3 jours avec prochaine occurrence ; jours de semaine (week-end sauté) ; pause, puis reprise d'un rappel échu ; suppression ; arrêt puis **redémarrage réel** (nouvelle composition sur la même base) avec mention du retard ; crash et ré-exécution sans doublon ; création et liste via l'IA ; commande complète avec ID court ; audit d'erreur.

## Limites connues

Aucune.
