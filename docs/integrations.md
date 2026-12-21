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

## Google Tasks (branche 24)
- Les tâches internes restent la source de vérité. Elles sont reflétées dans une liste Google dédiée, « Kuro-sensei », créée au besoin. Tes autres listes ne sont jamais lues.
- **Synchronisation** toutes les 10 min, et à la demande avec `/integrations synchroniser`. La table `external_links` fait la correspondance entre identifiants ; rien d'autre n'est copié.
- **Règles de réconciliation** :
  - Un changement d'un seul côté est recopié de l'autre côté.
  - Si les deux côtés ont changé depuis la dernière synchronisation, la modification la plus récente l'emporte.
  - Tâche terminée ou rouverte dans Google : même chose dans Kuro. Supprimée dans Google : annulée dans Kuro.
  - Annulée dans Kuro : supprimée dans Google.
  - Tâche créée dans la liste Google : importée.
  - Les tâches déjà terminées ou annulées dans Kuro ne sont pas exportées.
- Google Tasks ne garde que la date d'échéance. L'heure interne est conservée tant que la date ne change pas ; une date fixée dans Google donne une échéance à 23:59, heure locale.
- Les sous-tâches sont exportées à plat. Si Google termine une tâche dont des sous-tâches sont encore ouvertes, Kuro refuse et le signale dans le compte rendu de synchronisation.
- Après une déconnexion puis une reconnexion, les anciennes exportations sont rapprochées par titre au lieu d'être dupliquées.
- La liste « Kuro-sensei » est la tienne : son contenu est traité comme tes propres tâches.

## Notion (branche 25, facultatif)
1. Sur notion.so/profile/integrations, crée une intégration **interne** et copie son jeton dans `NOTION_TOKEN`.
2. Dans Notion, ouvre chaque page ou base que Kuro peut voir, puis menu `…` → **Connexions** → ajoute l'intégration. Kuro ne voit rien d'autre.
3. `/notion chercher|lire|noter`. Outils IA :
   - lecture, automatique : `notion_search`, `notion_read_page`, `notion_describe_source`, `notion_query` ;
   - écriture, avec confirmation par défaut : `notion_create_page`, `notion_update_page`.

Détails :
- **API** en version `2025-09-03` : les bases exposent des « data sources », interrogées par `data_sources/{id}/query`.
- **Propriétés** : les valeurs texte sont converties selon le type déclaré (titre, texte, nombre, sélection, statut, multi-sélection séparée par des virgules, date ISO, case à cocher, URL, e-mail, téléphone). Les autres types sont lisibles mais pas modifiables. Une propriété inconnue est refusée avant toute écriture.
- **Lecture** : seulement les blocs de premier niveau, 500 blocs et 12 000 caractères au maximum (le contenu tronqué est signalé).
- **Prompt injection** : tout ce qui vient de Notion arrive à l'IA balisé `<untrusted>`, et la consigne système interdit d'agir sur cette seule base. Les écritures restent soumises à confirmation.
- **Limites de débit** : environ 3 requêtes/s par intégration. Les réponses 429 sont retentées en respectant `Retry-After`.
