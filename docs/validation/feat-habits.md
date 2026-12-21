# Validation — `feat/habits`

Date : 2026-12-21 10:59 EAT · base : `develop` (556eaad)

## Commits

- `c184756` feat(habits): add habits and daily logs tables
- `5680d0e` feat(habits): add habit tracking with streaks, 30-day rate and AI tools
- `88dc6d4` feat(discord): add /habitudes command

## Vérifications

- Tests ciblés (`src/modules/habits src/interfaces/discord/commands/habits`) :
  - Test Files  2 passed (2)
  - Tests  7 passed (7)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  23 passed (23)
  - Tests  113 passed (113)
- Migrations : 13 fichier(s) ; base vierge OK (29 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  12 files changed, 2154 insertions(+), 1 deletion(-)

## Périmètre

Habitudes avec trois fréquences (chaque jour, jours précis, N fois par semaine), une note par jour local (unicité `habit, date`), série en cours, taux de réussite sur 30 jours (4 semaines pour l'hebdomadaire), statut du jour (attendue, faite), `pendingToday()` pour la surveillance, activation et désactivation, outils IA (`habit_create`, `habit_list`, `habit_log`) et commande `/habitudes creer|liste|fait|annuler|pause|reprendre`.

## Décisions

- Les dates de note sont des **dates locales** (fuseau du propriétaire) : une note à 00:30 heure locale compte pour le nouveau jour, même s'il est encore la veille en UTC (testé).
- Une journée pas encore faite ne casse pas la série ; un jour attendu manqué la remet à zéro. Les jours non attendus (fréquence « jours précis ») sont ignorés.
- Hebdomadaire : semaines ISO (lundi). La semaine en cours ne compte qu'une fois atteinte.
- Entrée « à plat » (`frequency`, `days`, `times`) pour l'IA et les commandes, convertie et validée en union discriminée. Les schémas JSON envoyés au modèle restent simples (pas de `oneOf`).
- Pas de note dans le futur, pas de double note.

## Cas couverts

Série quotidienne (jour en cours, rupture) ; frontière du jour local ; jours précis (jour attendu ou non) ; hebdomadaire (séries de semaines, semaine satisfaite) ; double note, date future, taux à 50 %, annulation, `pendingToday` ; note via l'IA avec série renvoyée ; commande complète (jours « 1, 3, 5 », validation).

## Limites connues

Aucune.
