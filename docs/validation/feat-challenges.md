# Validation — `feat/challenges`

Date : 2026-12-21 11:13 EAT · base : `develop` (9f6d1fc)

## Commits

- `f7d94f2` feat(challenges): add challenges table
- `3e1a41d` feat(challenges): generate, evaluate and score challenges with statistics
- `c162636` feat(discord): add /defis command

## Vérifications

- Tests ciblés (`src/modules/challenges src/interfaces/discord/commands/challenges`) :
  - Test Files  2 passed (2)
  - Tests  5 passed (5)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  31 passed (31)
  - Tests  137 passed (137)
- Migrations : 17 fichier(s) ; base vierge OK (39 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  12 files changed, 2939 insertions(+), 1 deletion(-)

## Périmètre

Défis personnels : génération par l'IA (catégorie libre, difficulté facultative, contexte d'un parcours d'apprentissage avec l'étape en cours et les lacunes, et les 5 défis récents pour varier) ou création manuelle. Cycle proposé → accepté → réussi / échoué / passé. Évaluation par l'IA du compte rendu selon le critère de réussite (score ≥ 50 = réussi). Statistiques : total, taux de réussite, score moyen, série de réussites, détail par catégorie. Outils IA (`challenge_generate`, `challenge_list`, `challenge_update`, `challenge_submit`) et commande `/defis nouveau|liste|accepter|passer|soumettre|stats`.

## Décisions

- Les sorties IA passent par `askJson` (validation Zod). Une sortie invalide n'enregistre rien.
- Un défi clos ne peut être ni resoumis ni passé.
- La série compte les réussites consécutives les plus récentes.

## Cas couverts

Génération, acceptation, évaluation réussie, refus de resoumission ; contexte du parcours transmis au modèle ; statistiques (taux, moyenne, série, catégories) et défi passé ; génération via l'outil IA ; commande complète.

## Limites connues

Aucune.
