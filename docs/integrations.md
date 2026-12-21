# Intégrations

Kuro fonctionne sans aucune intégration. Seules trois sont prévues : Google Agenda, Google Tasks et Notion (ADR 0004). `/integrations etat` affiche leur état.

## Socle commun (branche 22)
- **Secrets** : jetons chiffrés au repos en AES-256-GCM (`src/security/secrets.ts`), avec la clé `ENCRYPTION_KEY` (32 octets en base64, `openssl rand -base64 32`). La clé reste hors base, dans l'environnement de l'hébergeur. Si tu la perds, il suffit de reconnecter Google.
  - **Rotation** : mets la nouvelle clé dans `ENCRYPTION_KEY` et l'ancienne dans `ENCRYPTION_KEY_PREVIOUS`. Les secrets sont rechiffrés avec la nouvelle clé à leur prochain usage.
- **HTTP** (`src/integrations/http.ts`) :
  - délai d'attente de 20 s ;
  - 4 tentatives avec backoff exponentiel et gigue sur 429, 5xx et erreurs réseau ;
  - `Retry-After` respecté jusqu'à 60 s ;
  - pagination plafonnée.
  - Les en-têtes et les corps (jetons, contenus) ne sont jamais journalisés.
- **Erreurs** : `IntegrationError` de type `auth`, `forbidden`, `not_found`, `conflict`, `rate_limited`, `unavailable`, `invalid` ou `not_configured`, avec un message en français et seulement le code d'erreur court du fournisseur.

## Google (Agenda, Tasks)
1. Dans Google Cloud Console (gratuit), crée un projet, puis active **Google Calendar API** et **Google Tasks API**.
2. Configure l'écran de consentement OAuth en type « Externe » et ajoute ton compte comme utilisateur test.
3. Crée un identifiant OAuth de type **Application de bureau** (« Desktop app »). Ce type accepte la redirection locale `http://127.0.0.1:<port>`, sans URL publique.
4. Renseigne `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` et `ENCRYPTION_KEY`.
5. Dans Discord :
   - envoie `/integrations connecter-google` et ouvre le lien ;
   - accepte. Le navigateur arrive sur `http://127.0.0.1:53682/?…` : cette page ne se charge pas, c'est normal ;
   - copie son adresse complète et envoie `/integrations code adresse:<adresse>`.
6. Pour révoquer l'accès : `/integrations deconnecter-google`. L'accès est révoqué chez Google et les identifiants sont supprimés.

Détails de sécurité :
- **Scopes minimaux** : `calendar.events` et `tasks`.
- **PKCE (S256)** et `state` à usage unique, valables 15 min.
- Seul le jeton de rafraîchissement est stocké, chiffré. Les jetons d'accès restent en mémoire.
- Une autorisation révoquée ou expirée (`invalid_grant`) marque le compte en erreur, et Kuro demande de reconnecter.

> ⚠️ **Mode « Testing »** de l'écran de consentement : Google fait expirer le jeton après 7 jours, et il faut alors reconnecter. Pour une connexion durable, passe l'application en « In production ». Pour un usage personnel avec ces scopes, Google affiche un avertissement « application non vérifiée » qu'il faut accepter. C'est **ta décision**.

## Google Agenda (branche 23)
- Agenda principal du compte, lu à la demande. Rien n'est copié en base.
- `/agenda voir|ajouter|deplacer|supprimer`. Outils IA : `calendar_agenda` (lecture, automatique) ; `calendar_create`, `calendar_move`, `calendar_update` et `calendar_delete` (confirmation par défaut, réglable).
- **Conflits** : chaque création ou déplacement signale les événements chevauchants. Une modification échoue si l'événement a changé entre-temps dans Google (etag, `If-Match`).
- **Planning** : les événements avec horaire retirent leur créneau du temps libre. Les événements « journée entière » (fériés, anniversaires) ne bloquent rien. Si Google est indisponible, le plan est quand même produit et le signale.
- Titres, lieux et descriptions sont transmis à l'IA balisés `<untrusted>`.

## Notion
Il s'agit d'une intégration interne, avec le jeton `NOTION_TOKEN` : crée-la sur notion.so/profile/integrations, puis partage avec elle uniquement les pages et bases que Kuro peut voir. L'implémentation est prévue dans la branche 25.
