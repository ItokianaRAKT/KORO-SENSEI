# Validation — `feat/ai-provider`

Date : 2026-12-21 10:29 EAT · base : `develop` (19de88f)

## Commits

- `3ec8425` feat(ai): add provider-neutral LLM and embedding contracts
- `502117d` feat(ai): add Gemini chat and embedding adapters
- `be8f327` feat(ai): track AI calls and enforce a daily token budget

## Vérifications

- Tests ciblés (`src/ai`) :
  - Test Files  2 passed (2)
  - Tests  5 passed (5)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  6 passed (6)
  - Tests  27 passed (27)
- Migrations : 3 fichier(s) ; base vierge OK (7 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  15 files changed, 1111 insertions(+)

## Périmètre

Contrats neutres `LLM` / `Embedder` / `ToolSpec` / `ChatMessage`, adaptateurs Gemini (conversation avec appels d'outils, embeddings), `FakeLLM` scripté et `FakeEmbedder` déterministe (dans `src/testing/`, exclus du build), table `ai_calls`, suivi des tokens, plafond journalier (`AI_DAILY_TOKEN_BUDGET`, jour local).

## Décisions

- **Fournisseur conversationnel : Gemini** (`@google/genai`), modèle configurable (`GEMINI_MODEL`, défaut `gemini-2.5-flash`). Le SDK fait lui-même les reprises sur 408/429/5xx, limitées à 3 tentatives et 10 s. Les erreurs sont converties en `AiError` typée (`budget`, `rate_limit`, `auth`, …).
- Les signatures de pensée Gemini (`thoughtSignature`) sont conservées dans `ToolCall.providerData` et renvoyées telles quelles, comme l'exige l'API pour les appels d'outils en plusieurs tours.
- **Embeddings, recommandation : `gemini-embedding-001`.** Il est multilingue (français inclus), en tête des classements MTEB multilingues à sa sortie, et utilise la même clé que la conversation, donc aucun compte supplémentaire. Les vecteurs sont réduits à 768 dimensions (Matryoshka) puis normalisés. Alternative locale sans clé possible plus tard (ex. `multilingual-e5`) via la même interface `Embedder`. `EMBEDDINGS_PROVIDER=none` désactive la recherche sémantique (recherche plein texte seule).
- Coût : seuls les tokens sont enregistrés, pas d'estimation monétaire (les tarifs changent ; les tokens sont la mesure fiable). Pour les embeddings, l'API ne renvoie pas de compte : estimation de 4 caractères par token, signalée en commentaire `shortcut:`.
- Un appel échoué est enregistré avec 0 token et le message d'erreur.

## Cas couverts

Correspondance messages → contenus Gemini (fusion des résultats d'outils consécutifs, signature), réponse → texte/outils/usage (pensées ignorées, tokens de réflexion comptés en sortie) ; budget journalier (blocage puis reprise après minuit local) ; échec enregistré ; embeddings suivis, similarité, sérialisation BLOB.

## Limites connues

- Adaptateur Gemini non testé contre l'API réelle : aucune clé disponible. Seule la correspondance des données est testée hors ligne. À vérifier au premier lancement avec la clé.
