# Validation — `feat/scheduling`

Date : 2026-12-21 11:05 EAT · base : `develop` (2e61401)

## Commits

- `40ec431` feat(planning): add availability, exceptions and plans tables
- `9a379ee` feat(planning): propose day and week plans with load and conflict detection
- `1e075e1` feat(discord): add /planning command

## Vérifications

- Tests ciblés (`src/modules/planning src/interfaces/discord/commands/planning`) :
  - Test Files  2 passed (2)
  - Tests  8 passed (8)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  27 passed (27)
  - Tests  126 passed (126)
- Migrations : 15 fichier(s) ; base vierge OK (33 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  12 files changed, 2604 insertions(+), 1 deletion(-)

## Périmètre

Disponibilités hebdomadaires (créneaux HH:mm par jour), exceptions ponctuelles (indisponible toute la journée ou sur un créneau, créneau libre supplémentaire), calcul des fenêtres libres d'une date locale, plan proposé pour la journée ou la semaine, charge, conflits, engagements fixes, tâches non planifiées. Acceptation (rappels en début de bloc), rejet, outils IA (`plan_propose`, `plan_accept`, `availability_list`, `availability_exception`) et commande `/planning jour|semaine|accepter|rejeter|dispos|dispo-ajouter|dispo-vider|indispo`.

## Décisions

- **Algorithme déterministe, sans IA** : coût nul, résultat reproductible et testable. L'IA peut l'expliquer ou l'ajuster dans la conversation.
  - Ordre de placement : tâches en retard, puis par échéance, puis par priorité. Durée = estimation, ou 30 min par défaut.
  - Placement glouton dans la première fenêtre libre assez longue, jamais dans le passé (arrondi aux 5 min) ; les tâches parentes avec des sous-tâches ouvertes sont ignorées (on planifie les sous-tâches).
  - Conflits signalés : tâche déjà en retard, tâche qui finirait après son échéance, surcharge du premier jour (travail dû > temps libre), tâche à échéance sans créneau.
- **Le plan reste une proposition.** Rien n'est modifié tant qu'il n'est pas accepté. L'acceptation crée un rappel au début de chaque bloc futur. `plan.apply` est en `confirm` par défaut pour l'IA. Reproposer le même jour remplace le plan et supprime ses rappels.
- Unicité `(kind, date)` : un plan par jour, un plan par semaine (clé = lundi).

## Cas couverts

Fenêtres avec exceptions (créneau retiré, créneau ajouté, journée off, week-end) ; ordre de placement, retard, fin après échéance, surcharge, tâche trop longue ; pas de placement dans le passé, sous-tâches à la place de la tâche parente ; plan hebdomadaire et engagements fixes ; acceptation → rappels réellement remis, reproposition → rappels retirés ; acceptation par l'IA soumise à confirmation ; validations ; commande complète.

## Limites connues

- Une tâche n'est pas découpée sur plusieurs créneaux : une tâche plus longue que tout créneau libre est signalée comme non planifiable.
