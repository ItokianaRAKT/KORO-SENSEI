# Validation — `feat/proactive-monitoring`

Date : 2026-12-21 15:32 EAT · base : `develop` (c8d7a8a)

## Commits

- `e114314` feat(monitoring): add detectors and hourly proactive cycle (untested checkpoint)
- `9e383a4` refactor(monitoring): adapt detectors and cycle to async PostgreSQL
- `dbc2da3` test(monitoring): cover the daily rhythm, dedupe, AI cap, overload confirmation and crash recovery

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  38 passed | 1 skipped (39)
  - Tests  163 passed | 2 skipped (165)
- Migrations : 3 fichier(s) ; base vierge PGlite OK (40 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  9 files changed, 3711 insertions(+)

## Portée

Branche 21 : surveillance proactive. Le travail du point de contrôle `e114314` est conservé, puis adapté à l'architecture corrigée (PostgreSQL, services asynchrones).

- Un cycle par heure de 07:00 à 23:00 (17 créneaux), idempotent par créneau (`monitor_cycles`).
- 8 détecteurs déterministes : tâches en retard ou bientôt dues, engagements non tenus, habitudes du soir, projets inactifs, objectifs en danger, révisions dues, surcharge du jour.
- Une situation (empreinte) n'est signalée qu'une fois. Un projet inactif est signalé une fois par semaine d'inactivité ; c'était une seule fois au total au point de contrôle.
- Une notification groupée par cycle, avec la clé `monitor:<créneau>`.
- Escalade vers l'IA seulement pour une situation grave ou pour 3 signaux ou plus, plafonnée à 6 par jour local.
- En cas de surcharge, le plan du jour est préparé et soumis à l'`ActionGate`, avec un bouton de confirmation.

## Tests ajoutés (`monitoring.test.ts`)
- Journée complète de 06:30 au lendemain 06:30 : exactement 17 cycles (07 à 23) ; une tâche en retard signalée une seule fois, sans appel IA.
- 17 situations graves : 6 escalades IA exactement, puis messages déterministes.
- Surcharge : un bouton de confirmation est proposé, et la confirmation accepte le plan.
- Crash après la mise en file du message : la relance termine le cycle sans second message, et le créneau terminé n'est pas rejoué.
- Projet inactif : rien à 6 jours, un signalement à 8 jours, rien le lendemain, un nouveau signalement à 15 jours.

## Limites
- L'heure affichée dans « Point de HH:MM » est l'heure réelle d'exécution ; après une interruption, elle peut différer de l'heure du créneau.
- Les escalades IA dépendent de Gemini, qui n'est pas configuré : elles ne sont testées qu'avec un LLM factice.
