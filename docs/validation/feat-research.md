# Validation — `feat/research`

Date : 2026-12-21 11:16 EAT · base : `develop` (61b3d9f)

## Commits

- `3fae4d2` feat(research): add provider-neutral web search port and Tavily adapter
- `de38964` feat(research): add research runs table
- `e239df2` feat(research): summarise untrusted web results with sources in an isolated call
- `9fab5bd` feat(discord): add /recherche command

## Vérifications

- Tests ciblés (`src/modules/research src/interfaces/discord/commands/research`) :
  - Test Files  2 passed (2)
  - Tests  8 passed (8)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  33 passed (33)
  - Tests  145 passed (145)
- Migrations : 18 fichier(s) ; base vierge OK (40 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  18 files changed, 2945 insertions(+), 4 deletions(-)

## Périmètre

Port `SearchProvider` indépendant du fournisseur, adaptateur Tavily, `wrapUntrusted`, service de recherche (recherche brute, synthèse sourcée, historique `research_runs`), outil IA `web_research` et commande `/recherche question|historique`.

## Évaluation des fournisseurs (décembre 2026)

| Fournisseur | Offre gratuite | Remarques |
|---|---|---|
| **Tavily** (retenu) | 1 000 crédits/mois, sans carte bancaire ; 1 crédit par recherche de base | API conçue pour les LLM, renvoie des extraits de contenu, filtre « news » par période (utile pour la veille) |
| Brave Search API | Plus d'offre gratuite depuis février 2026 : 5 $ de crédit/mois, carte bancaire obligatoire | Index indépendant ; extraits plus courts |
| Ancrage Google Search via Gemini | Selon l'offre Gemini | Renvoie une réponse déjà synthétisée : moins de contrôle sur l'isolement du contenu non fiable |

Sources : [docs Tavily — crédits](https://docs.tavily.com/documentation/api-credits), [Implicator — fin de l'offre gratuite Brave](https://www.implicator.ai/brave-drops-free-search-api-tier-puts-all-developers-on-metered-billing.md), [tarifs Brave](https://api-dashboard.search.brave.com/documentation/pricing). Les tarifs sont à reconfirmer sur les pages officielles avant usage intensif.

## Sécurité : contenu non fiable

1. Tout contenu web est encadré par `<untrusted>…</untrusted>`. Les balises présentes dans le contenu sont neutralisées : il ne peut pas « sortir » du cadre.
2. La synthèse se fait par un appel **sans outils** (`purpose=summary`) : un texte injecté ne peut déclencher aucune action à ce stade.
3. La synthèse renvoyée à la conversation reste marquée `<untrusted>`, et les instructions système interdisent d'agir sur sa seule base.
4. Les actions sensibles (suppression, acceptation de plan…) restent soumises à confirmation par le propriétaire.

Testé : une page piégée demandant `memory_forget` ne déclenche rien.

## Décisions

- Sans fournisseur configuré, l'erreur est explicite (variables à renseigner) et le reste du bot fonctionne. Un avertissement est journalisé au démarrage.
- Aucun résultat → « Aucun résultat trouvé. », sans appel IA.
- Seules les URL `http(s)` sont conservées, le contenu est tronqué à 4 000 caractères par résultat et la requête expire au bout de 20 s.

## Cas couverts

Neutralisation des balises ; synthèse sans outils avec contenu encadré ; injection sans effet de bout en bout ; absence de fournisseur ; résultats vides ; requête Tavily conforme à la documentation et correspondance des résultats ; erreur HTTP ; commande.

## Limites connues

- Adaptateur Tavily non testé contre l'API réelle (pas de clé) : le format de requête et de réponse suit la documentation officielle.
