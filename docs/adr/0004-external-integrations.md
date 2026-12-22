# ADR 0004 — Intégrations externes : Google Calendar, Google Tasks, Notion

Statut : accepté (21/12/2026). Implémentation dans les branches 22 à 25. Aucune autre intégration.

## Décision
- **Ports dans le domaine, adaptateurs dans `src/integrations/<fournisseur>/`.** Le domaine ne voit que :
  - `CalendarPort` : lister les événements et créneaux occupés d'une période ; créer, modifier, déplacer, supprimer un événement ;
  - `TaskListPort` : lister (avec pagination et `updatedMin`), créer, modifier, terminer, rouvrir, supprimer ;
  - `NotionPort` : rechercher, lire une page (contenu et propriétés), créer et modifier une page, interroger une source de données, créer et modifier des entrées.
- **Propriété des données.** Koro reste la source de vérité de ses données internes. On ne copie pas les données externes :
  - Calendar est lu à la demande ; seuls les identifiants des événements créés par Koro sont gardés ;
  - Notion est lu à la demande ; seuls des liens vers les pages sont gardés.
  - Google Tasks est la seule exception : une table `external_links` (`entity`, `entity_id`, `provider`, `external_id`, `etag`, `remote_updated_at`, `synced_at`) fait correspondre les tâches internes et une liste Google dédiée. Une réconciliation périodique lit les changements distants (`updatedMin`), applique le plus récent des deux côtés (l'etag détecte les conflits) et propage terminées, rouvertes et supprimées.
- **Authentification.**
  - Google : OAuth 2.0, code d'autorisation + PKCE, scopes minimaux (événements de l'agenda, `tasks`), jeton de rafraîchissement, révocation au débranchement.
  - Notion : intégration interne, avec un jeton fourni par l'utilisateur. Elle n'accède qu'aux pages explicitement partagées avec elle.
- **Secrets** : chiffrés au repos (AES-256-GCM, clé `ENCRYPTION_KEY` hors base, identifiant de clé pour la rotation) dans une table `integration_accounts`. Jamais journalisés.
- **Client HTTP commun** :
  - délai d'attente ;
  - nouvelles tentatives avec backoff exponentiel et gigue sur 429 / 5xx, en respectant `Retry-After` ;
  - pagination ;
  - erreurs normalisées : `IntegrationError` de type `auth`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `unavailable` ou `invalid`.
- **Sécurité** :
  - tout contenu externe (Notion, descriptions d'événements, notes de tâches) est encadré `<untrusted>` avant d'entrer dans un prompt ;
  - les écritures externes passent par l'`ActionGate` : niveau `confirm` par défaut pour toute écriture ou suppression externe (agenda, Notion ; Google Tasks suit les tâches internes), réglable par le propriétaire ;
  - Koro fonctionne sans aucune intégration connectée.

## Points à vérifier à l'implémentation
- **Google, mode « Testing »** : les jetons de rafraîchissement expirent après 7 jours. Pour un usage durable, il faut passer l'application en « In production » ; Google affiche alors un avertissement « application non vérifiée » pour un usage personnel. C'est une décision du propriétaire.
- **Redirection OAuth (décidé en branche 22)** : redirection locale `http://127.0.0.1:53682/` (client Google « Desktop app »). Le propriétaire colle l'adresse obtenue dans `/integrations code`. Aucune URL publique ni port entrant n'est nécessaire, quel que soit l'hébergeur.
- **Notion** : version d'API `2025-09-03` (les « data sources » remplacent `/databases`). Environ 3 requêtes/s par intégration, plus une limite par espace de travail.
