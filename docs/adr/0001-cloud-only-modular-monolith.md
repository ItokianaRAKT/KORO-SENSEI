# ADR 0001 — Cloud uniquement, monolithe modulaire

Statut : accepté (21/12/2026)

## Contexte
Kuro-sensei doit fonctionner ordinateur de l'utilisateur éteint. Discord est l'interface, Gemini le fournisseur d'IA. Les seules intégrations externes sont Google Calendar, Google Tasks et Notion.

## Décision
- **Un seul déployable** : un processus Node persistant, organisé en monolithe modulaire. Pas de microservices.
- **Aucun agent local** : pas d'accès au poste, au système de fichiers, au terminal, à Git ni au système d'exploitation de l'utilisateur. Pas de base locale à synchroniser.
- **Couches** :
  - `interfaces/` : transport Discord ;
  - `app/` : composition et démarrage ;
  - `modules/` : domaine ;
  - `ai/` : orchestration et port LLM ;
  - `ai/provider/` : adaptateur Gemini ;
  - `research/` : adaptateur de recherche web ;
  - `integrations/` : adaptateurs Google et Notion (à venir) ;
  - `runtime/` : planificateur, notifications, surveillance, routines, boîte de réception ;
  - `security/` : permissions, confirmations, audit ;
  - `db/` : client, migrations, sauvegardes.
- Le domaine ne dépend ni de Discord, ni d'un SDK externe, ni d'un pilote de base (règle ESLint `no-restricted-imports`). Les fournisseurs se remplacent via des interfaces explicites.
- Les modules accèdent aux données via Drizzle dans leur service, sans couche « repository » supplémentaire. Drizzle est un constructeur de requêtes indépendant du pilote, et une couche de plus ne protégerait d'aucun changement prévu.

## Conséquences
Déploiement simple : un processus et une base. La surveillance (07–23 h), les routines et les rappels tournent dans ce processus, indépendamment des messages reçus.
