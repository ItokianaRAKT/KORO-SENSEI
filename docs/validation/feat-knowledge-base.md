# Validation — `feat/knowledge-base`

Date : 2026-12-21 10:51 EAT · base : `develop` (83d6e49)

## Commits

- `99ca8e0` feat(knowledge): add knowledge items, tags and FTS5 index
- `eb369e6` feat(knowledge): add library service with hybrid full-text and semantic search
- `17a445b` feat(discord): add /connaissances command

## Vérifications

- Tests ciblés (`src/modules/knowledge src/interfaces/discord/commands/knowledge`) :
  - Test Files  2 passed (2)
  - Tests  8 passed (8)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  17 passed (17)
  - Tests  95 passed (95)
- Migrations : 10 fichier(s) ; base vierge OK (21 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  14 files changed, 2675 insertions(+), 1 deletion(-)

## Périmètre

Bibliothèque de connaissances : éléments typés (note, idée, concept, ressource, lien, résumé), titre, contenu, URL, catégorie, tags normalisés (minuscules, sans `#`, espaces → `-`), liens facultatifs vers un projet ou un parcours d'apprentissage, suppression logique. Index FTS5 sans accents tenu à jour par triggers, embeddings, recherche hybride, réindexation quotidienne à 03:10, outils IA (`knowledge_add`, `knowledge_search`, `knowledge_get`, `knowledge_delete`) et commande `/connaissances ajouter|chercher|liste|voir|supprimer|tags`.

## Décisions

- **Recherche hybride.** Classement FTS5 bm25 (titre pondéré ×3) et classement cosinus (seuil 0,3), fusionnés par *reciprocal rank fusion* (k = 60). Robuste sans calibrer des scores hétérogènes.
- La requête FTS est construite mot par mot (`"mot"*` OR …) : aucune syntaxe FTS de l'utilisateur n'est interprétée, ce qui protège contre les injections FTS.
- Le FTS5 est en migration SQL personnalisée (`0009_knowledge_fts.sql`) : drizzle-kit ne gère pas les tables virtuelles.
- `project_id` et `learning_path_id` sont de simples colonnes texte : les tables cibles n'existent pas encore. L'intégrité est assurée par les services qui les renseignent.
- URL : seules `http(s)` sont acceptées, et une URL active ne peut pas être enregistrée deux fois.
- Les embeddings partagent l'infrastructure de la mémoire (`tryEmbed`, `rankBySimilarity`) et sa dégradation propre.

## Cas couverts

Tags normalisés et filtres ; URL en double ou invalide, titre vide ; FTS sans accents, suivi des mises à jour et suppressions (triggers) ; résultat sémantique sans mot commun dans le titre ; requête FTS assainie ; ajout et recherche par l'IA ; réindexation ; commande complète.

## Limites connues

Aucune.
