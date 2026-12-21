# Validation — `feat/daily-routines`

Date : 2026-12-21 16:13 EAT · base : `develop` (b9eb3f2)

## Commits

- `ca6bdd8` feat(routines): morning briefing and evening review as persistent daily jobs
- `d9b9832` feat(discord): /routines to view, configure and preview the routines

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  52 passed | 1 skipped (53)
  - Tests  206 passed | 2 skipped (208)
- Migrations : 5 fichier(s) ; base vierge PGlite OK (43 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  7 files changed, 344 insertions(+), 1 deletion(-)

## Portée

Branche 26 : routines quotidiennes. Elles sont séparées de la surveillance horaire (branche 21) et des rappels.

- Briefing du matin, à 07:00 par défaut :
  - agenda du jour, si Google est connecté ;
  - tâches en retard et à rendre aujourd'hui ;
  - engagements, habitudes du jour, révisions dues.
- Bilan du soir, à 22:00 par défaut :
  - tâches terminées dans la journée, état des habitudes ;
  - tâches et agenda du lendemain ;
  - question de réflexion.
- Chaque routine est réglable (heure, minute, activée ou non) avec `/routines regler`. Les réglages sont persistants et le job est replanifié.
- Les routines sont des jobs persistants du planificateur (multi-processus sûrs) :
  - un seul message par date locale (clé `routine:<type>:<date>`) ;
  - une exécution en retard de plus de 3 h (panne) est ignorée plutôt qu'envoyée hors de propos.
- Le contenu est déterministe, avec une seule ligne de conseil IA dans la voix de `personality.txt`. Si l'IA est indisponible, le message part sans cette ligne. Le texte de l'agenda arrive à l'IA balisé `<untrusted>`.
- Agenda indisponible : signalé dans le message, sans échec.
- `/routines voir|regler|maintenant`.
- Kit de test : routines désactivées par défaut, comme l'extraction de mémoire, pour ne pas perturber les autres tests.

## Tests ajoutés (5)
- Briefing complet à 07:00, contenu exact, agenda balisé non fiable dans le prompt, puis un briefing par jour sur 25 h, et le bilan entre les deux.
- Bilan de 22:00 sans IA disponible.
- Heure configurée respectée, désactivation, exécution en retard de 4 h ignorée, validation de l'heure.
- Agenda en panne signalé.
- `/routines` de bout en bout.
