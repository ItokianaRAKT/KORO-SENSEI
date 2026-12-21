# Validation — `feat/decisions`

Date : 2026-12-21 11:21 EAT · base : `develop` (795f0ce)

## Commits

- `c4ff149` feat(decisions): add decisions table
- `22c409c` feat(decisions): analyse options with personal context and track outcomes
- `50e2d9a` feat(discord): add /decisions command

## Vérifications

- Tests ciblés (`src/modules/decisions src/interfaces/discord/commands/decisions`) :
  - Test Files  2 passed (2)
  - Tests  4 passed (4)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  37 passed (37)
  - Tests  153 passed (153)
- Migrations : 20 fichier(s) ; base vierge OK (43 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  12 files changed, 3228 insertions(+), 1 deletion(-)

## Périmètre

Aide à la décision : analyse par l'IA de 2 options ou plus (avantages, inconvénients, risques, score /10, recommandation, raisonnement) à partir du contexte personnel (mémoire) et, sur demande, d'une recherche web. Enregistrement du choix et des raisons, rappel de bilan à la date choisie, enregistrement du résultat. Outils IA (`decision_analyze`, `decision_record`, `decision_list`) et commande `/decisions analyser|choisir|bilan|voir|liste`.

## Décisions

- Le contexte personnel vient de `MemoryService.contextFor`, c'est-à-dire de la même source que la conversation.
- La recherche web éventuelle est encadrée `<untrusted>` et ses URL sont conservées comme sources « à vérifier ».
- Le rappel de bilan réutilise le module `reminders` (`target_type='decision'`). Il est supprimé une fois le bilan saisi.
- Une décision prise ne peut pas être reprise. Le bilan exige une décision prise.

## Cas couverts

Analyse avec souvenir pertinent transmis, présentation triée par score, choix, refus d'un second choix, rappel de bilan remis le lendemain, bilan ; recherche web encadrée et sources ; validations ; commande complète.

## Limites connues

Aucune.
