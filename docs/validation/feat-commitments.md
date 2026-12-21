# Validation — `feat/commitments`

Date : 2026-12-21 11:01 EAT · base : `develop` (78f3175)

## Commits

- `1775879` feat(commitments): add commitments table
- `f5cf76d` feat(commitments): track commitments with linked reminders and derived lateness
- `2666265` feat(discord): add /engagements command

## Vérifications

- Tests ciblés (`src/modules/commitments src/interfaces/discord/commands/commitments`) :
  - Test Files  2 passed (2)
  - Tests  5 passed (5)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  25 passed (25)
  - Tests  118 passed (118)
- Migrations : 14 fichier(s) ; base vierge OK (30 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  12 files changed, 2132 insertions(+), 1 deletion(-)

## Périmètre

Engagements (description, contexte, envers qui, échéance, statut ouvert / tenu / annulé), rappels liés créés automatiquement 24 h et 1 h avant l'échéance (seulement ceux encore à venir), suppression des rappels quand l'engagement est tenu ou annulé, réarmement à la réouverture ou au report, outils IA (`commitment_create`, `commitment_list`, `commitment_update`) et commande `/engagements ajouter|liste|tenu|annuler|reporter`.

## Décisions

- **« En retard » est dérivé, pas stocké** : un engagement ouvert dont l'échéance est passée est en retard. On évite ainsi une tâche planifiée qui changerait un statut et pourrait diverger. `late()` alimentera la surveillance proactive.
- Les rappels réutilisent le module `reminders` (`target_type='commitment'`), avec ses garanties : rattrapage et idempotence.
- Les transactions imbriquées (engagement + rappel + tâche) ont été vérifiées : un échec annule l'ensemble.

## Cas couverts

Rappels à J-1 et H-1 effectivement remis aux bonnes heures (simulation de 49 h) ; rappels passés ignorés ; retard dérivé ; tenu → rappels supprimés, rouvert → réarmés, reporté → recalculés ; création par l'IA ; commande complète.

## Limites connues

Aucune.
