# Validation — `feat/reviews`

Date : 2026-12-21 16:20 EAT · base : `develop` (a673185)

## Commits

- `07ddac5` feat(reviews): weekly and monthly reviews with retrospectives
- `d0b6b39` feat(discord): /bilan for daily, weekly and monthly reviews and retrospectives

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  54 passed | 1 skipped (55)
  - Tests  211 passed | 2 skipped (213)
- Migrations : 6 fichier(s) ; base vierge PGlite OK (44 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  12 files changed, 3827 insertions(+), 2 deletions(-)

## Portée

Branche 27 : bilans et rétrospectives.

- Le bilan du jour existe déjà : c'est la routine de 22:00. `/bilan jour` l'affiche à la demande.
- `ReviewService` :
  - bilans de semaine (du lundi au dimanche) et de mois ;
  - faits mesurés : tâches terminées, créées et en retard ; engagements tenus ou en retard ; habitudes ; objectifs ; projets actifs et à l'arrêt ;
  - une analyse IA facultative (tendance et deux ajustements) ; une panne de l'IA est sans effet sur le reste.
- Table `reviews`, une ligne par période. La rétrospective du propriétaire (ce qui a marché, ce qui est à améliorer, le focus suivant) est conservée quand le bilan est régénéré. Le focus est rappelé au bilan suivant.
- Envois automatiques (jobs persistants) : bilan de la semaine le dimanche à 20:00, bilan du mois précédent le 1er à 09:00. Une exécution en retard de plus de 12 h est ignorée ; `/bilan` reste disponible à la demande.
- Enregistrer une rétrospective sans bilan existant n'appelle pas l'IA.
- `/bilan jour|periode|retro|historique`.

## Tests ajoutés (5)
- Statistiques exactes d'une semaine.
- Bilan de semaine envoyé le dimanche à 20:00, avec le focus de la rétrospective précédente et l'analyse IA.
- Bilan du mois envoyé seulement le 1er, pour le mois écoulé.
- Rétrospective conservée à la régénération ; rétrospective vide refusée.
- `/bilan` de bout en bout.
- Test existant ajusté : `reminders` filtre désormais ses propres messages, car le bilan du dimanche est un autre message.
