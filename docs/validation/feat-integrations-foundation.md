# Validation — `feat/integrations-foundation`

Date : 2026-12-21 15:40 EAT · base : `develop` (03b09fe)

## Commits

- `79b8772` feat(security): encrypt secrets at rest with AES-256-GCM and key rotation
- `e1b5896` feat(integrations): HTTP client with retries, backoff, Retry-After and normalised errors
- `f8981e1` feat(integrations): connect Google with OAuth 2.0 (PKCE, refresh, revocation) and /integrations

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  42 passed | 1 skipped (43)
  - Tests  176 passed | 2 skipped (178)
- Migrations : 4 fichier(s) ; base vierge PGlite OK (42 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  22 files changed, 4059 insertions(+), 4 deletions(-)

## Portée

Branche 22 : socle des intégrations (ADR 0004). Aucune intégration métier dans cette branche.

- `SecretBox` : AES-256-GCM, IV aléatoire, authentification de l'intégrité, identifiant de clé, rotation (`ENCRYPTION_KEY_PREVIOUS`).
- `HttpClient` : délai d'attente, 4 tentatives, backoff exponentiel avec gigue, `Retry-After` (plafonné à 60 s), formulaires et JSON, `collectPages`.
- `IntegrationError` : 8 types normalisés, avec seulement le code d'erreur court du fournisseur (jamais le corps de la réponse).
- `GoogleAuth` :
  - code d'autorisation + PKCE S256 ;
  - `state` à usage unique de 15 min, persistant (`oauth_pending`), donc il survit à un redémarrage ;
  - jeton de rafraîchissement chiffré (`integration_accounts`), jetons d'accès en mémoire ;
  - rafraîchissement automatique ; `invalid_grant` marque le compte en erreur ;
  - révocation (au mieux) puis suppression des identifiants ; audit de la connexion et de la déconnexion.
- `/integrations` : `etat`, `connecter-google`, `code`, `deconnecter-google`.
- Configuration : `ENCRYPTION_KEY`, `ENCRYPTION_KEY_PREVIOUS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `NOTION_TOKEN`. Documentation dans `docs/integrations.md`.
- Décision technique : `fetch` natif plutôt que les SDK `googleapis` et `@notionhq/client`. On évite ainsi des dépendances lourdes pour quelques appels REST, et le transport reste factice dans les tests.

## Tests ajoutés (20)
- Secrets : aller-retour, texte en clair jamais stocké, falsification et mauvaise clé détectées, rotation.
- HTTP : reprises sur 429 (avec `Retry-After`), 5xx et erreurs réseau ; abandon ; `Retry-After` trop long ; erreurs sans fuite du corps ; corps formulaire et JSON ; pagination plafonnée.
- OAuth :
  - PKCE vérifié (le challenge correspond au verifier envoyé) ;
  - jeton chiffré en base ; cache du jeton d'accès ; rafraîchissement ;
  - `invalid_grant` : compte marqué en erreur, sans nouvel appel ensuite ;
  - `state` étranger, réutilisation et expiration refusés ; code seul accepté ; refus de Google ;
  - déconnexion même si la révocation échoue ; audit ;
  - configuration absente.
- Commande `/integrations` de bout en bout, y compris l'avertissement en cas de scopes partiels.

## Limites
- Aucun appel réel à Google : aucun identifiant OAuth n'est fourni. Les échanges sont testés avec un transport factice conforme à la documentation OAuth de Google.
- Mode « Testing » de Google : le jeton expire après 7 jours, voir `docs/integrations.md`. Décision du propriétaire.
