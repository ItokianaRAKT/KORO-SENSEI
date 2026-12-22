# Validation — `feat/ai-conversation`

Date : 2026-12-21 10:32 EAT · base : `develop` (6da2753)

## Commits

- `020bce6` feat(ai): persist conversations and recent message history
- `9456019` feat(ai): load owner-provided personality with a clear warning when absent
- `e16fb05` feat(ai): add permission-gated tool registry with confirmation flow
- `bc4bf35` feat(ai): add tool-calling orchestrator with error handling

## Vérifications

- Tests ciblés (`src/ai`) :
  - Test Files  3 passed (3)
  - Tests  14 passed (14)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  7 passed (7)
  - Tests  36 passed (36)
- Migrations : 4 fichier(s) ; base vierge OK (9 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  10 files changed, 1001 insertions(+), 1 deletion(-)

## Périmètre

`PersonalitySource` (lecture de `personality.txt`), registre d'outils typé par Zod (schéma JSON envoyé au modèle), boucle d'appels d'outils (8 étapes au maximum), conversations et messages persistés, contexte récent (30 messages), fournisseurs de contexte additionnels, gestion des erreurs IA, kit de test commun.

## Décisions

- **`personality.txt` n'est pas rédigé.** S'il est absent ou vide, Koro reste fonctionnel avec des instructions neutres. Un avertissement explicite est journalisé une fois (`MISSING_PERSONALITY_WARNING`), puis de nouveau si le fichier disparaît. Le fichier est relu à chaque message : une modification s'applique sans redémarrage.
- Les instructions de base sont strictement fonctionnelles : langue, date et fuseau, usage des outils, format de date, règles de confirmation, contenu `<untrusted>`. Le ton est laissé à la personnalité.
- Chaque outil déclare sa capacité et son niveau par défaut. Toute exécution demandée par le modèle passe par `ActionGate`. Une erreur d'outil ou des arguments invalides sont renvoyés au modèle sous forme de données, sans faire planter le tour.
- L'historique est coupé pour commencer sur un message utilisateur : un échange d'outil n'est jamais coupé en deux.

## Cas couverts

Boucle d'outils et persistance, historique au tour suivant, schéma sans `$schema` ; erreur d'outil, arguments invalides, outil inconnu ; confirmation puis exécution unique ; niveau `propose` jamais exécuté ; boucle infinie interrompue ; erreur IA lisible ; remise à zéro du contexte ; fournisseurs de contexte ; personnalité absente (un seul avertissement) puis présente.

## Limites connues

Aucune.
