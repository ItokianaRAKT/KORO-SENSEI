# Validation — `feat/watch-topics`

Date : 2026-12-21 11:19 EAT · base : `develop` (6f3a14c)

## Commits

- `4556dd8` feat(watch): add watch topics and hits tables
- `3f781ff` feat(watch): run scheduled watch topics and notify only new results
- `fff89ee` feat(discord): add /veille command

## Vérifications

- Tests ciblés (`src/modules/watch src/interfaces/discord/commands/watch`) :
  - Test Files  2 passed (2)
  - Tests  4 passed (4)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  35 passed (35)
  - Tests  149 passed (149)
- Migrations : 19 fichier(s) ; base vierge OK (42 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  12 files changed, 3088 insertions(+), 1 deletion(-)

## Périmètre

Veille persistante : sujets (requête, quotidienne ou hebdomadaire le lundi, heure locale), exécutés par le planificateur (`watch:<id>`), mémorisation des URL déjà vues (unicité `topic, url`), synthèse des seules nouveautés, notification sourcée. Pause, reprise, suppression, lancement manuel, outils IA (`watch_create`, `watch_list`, `watch_delete`) et commande `/veille ajouter|liste|lancer|pause|reprendre|supprimer`.

## Décisions

- **Idempotence.** La notification a pour clé `watch:<topic>:<occurrence>`. Si une même occurrence est rejouée après un crash, les URL sont déjà connues : il n'y a ni doublon ni nouvel appel de synthèse.
- **Coût.** Une recherche Tavily par exécution (filtre « news » sur 2 ou 8 jours), et une synthèse IA seulement s'il y a du nouveau.
- Le contenu web reste traité comme non fiable : la synthèse est faite sans outils (module recherche) et la notification précise « Contenu issu du web : à vérifier ».
- Créer une veille sans fournisseur de recherche est refusé avec un message explicite.

## Cas couverts

Trois jours simulés : 2 notifications, la seconde ne contient que l'URL nouvelle, et aucune quand rien n'est nouveau ; pause, reprise, suppression (tâche annulée) ; fournisseur absent ; commande (lancement manuel, deuxième lancement sans nouveauté).

## Limites connues

Aucune au-delà de celles de l'adaptateur Tavily (non testé contre l'API réelle).
