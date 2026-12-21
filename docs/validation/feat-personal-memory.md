# Validation — `feat/personal-memory`

Date : 2026-12-21 10:48 EAT · base : `develop` (36a3c28)

## Commits

- `fe424f7` feat(ai): add shared semantic ranking and text fallback helpers
- `6be13d9` feat(ai): run background turn listeners without delaying replies
- `c7b3f1a` feat(memory): add memories table with embeddings and supersession
- `66e65ea` feat(memory): add personal memory with dedupe, filtered extraction and context injection
- `aeff066` feat(discord): add /memoire command

## Vérifications

- Tests ciblés (`src/modules/memory src/interfaces/discord/commands/memory`) :
  - Test Files  2 passed (2)
  - Tests  9 passed (9)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  15 passed (15)
  - Tests  87 passed (87)
- Migrations : 8 fichier(s) ; base vierge OK (13 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  16 files changed, 1438 insertions(+), 3 deletions(-)

## Périmètre

Mémoire personnelle (`memories`) : types (profil, préférence, ambition, événement, compétence, difficulté, projet, autre), importance 1 à 5, source, remplacement historisé, suppression logique, embeddings. Recherche sémantique avec repli plein texte, injection dans le contexte (faits essentiels et souvenirs pertinents), extraction automatique filtrée après chaque tour (en arrière-plan), réindexation quotidienne à 03:00, outils IA et commande `/memoire liste|chercher|ajouter|oublier|auto`.

## Décisions

- **Bruit.** L'extraction est ignorée pour les messages de moins de 20 caractères, ne garde que les faits d'importance ≥ 3 (5 faits au plus par message), et peut être désactivée (`/memoire auto`).
- **Doublons.** Texte identique à la normalisation près, ou similarité cosinus ≥ 0,92. Le souvenir existant est renvoyé et son importance éventuellement relevée.
- **Contradictions.** Le modèle d'extraction reçoit les 5 souvenirs les plus proches et peut indiquer `replaces`. L'ancien souvenir est marqué `superseded_by` : il est conservé pour l'historique mais n'est plus utilisé. `replaces` n'est accepté que s'il désigne un souvenir réellement proposé, ce qui protège contre un ID inventé.
- **Contexte.** Faits d'importance 5 toujours inclus, plus les souvenirs de similarité ≥ 0,55. Ces seuils sont des constantes à ajuster après usage réel avec `gemini-embedding-001`.
- **Dégradation.** Si les embeddings sont désactivés, en panne ou hors budget, l'écriture continue sans vecteur, la recherche passe en plein texte (sans accents ni casse), et la réindexation complète ensuite. Les vecteurs d'un autre modèle sont ignorés (changement de modèle sûr).
- **Coût.** Un appel d'extraction par message suffisamment long (`purpose=extraction`, 600 tokens de sortie au plus) et un embedding de requête par message, le tout compté dans le budget journalier.
- Les écouteurs de fin de tour ne retardent jamais la réponse. `orchestrator.idle()` est attendu à l'arrêt.
- Kit de test : extraction automatique désactivée par défaut (déterminisme des scripts IA) ; les tests de mémoire l'activent.

## Cas couverts

Doublon exact et doublon sémantique (même sens, ordre différent) ; remplacement historisé ; recherche sémantique et repli plein texte sans accents ; extraction après un tour (réponse non retardée, fait de faible importance filtré, contradiction remplacée, souvenirs proches fournis au modèle) ; message court, extraction désactivée, sortie non JSON ; injection dans le prompt (essentiel + pertinent, hors sujet exclu) ; réindexation ; oubli par outil IA soumis à confirmation ; commande complète.

## Limites connues

- Seuils de similarité calibrés par raisonnement, pas encore mesurés sur des vecteurs Gemini réels.
