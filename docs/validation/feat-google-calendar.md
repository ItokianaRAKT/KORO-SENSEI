# Validation — `feat/google-calendar`

Date : 2026-12-21 15:49 EAT · base : `develop` (7cf2a33)

## Commits

- `20fbe5a` feat(calendar): Google Calendar adapter behind a CalendarPort
- `d33de57` feat(calendar): agenda service and AI tools with conflict detection
- `b597b60` feat(planning): subtract calendar events from free time
- `567d0f1` feat(discord): /agenda to view, add, move and delete events

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  45 passed | 1 skipped (46)
  - Tests  184 passed | 2 skipped (186)
- Migrations : 4 fichier(s) ; base vierge PGlite OK (42 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  18 files changed, 582 insertions(+), 20 deletions(-)

## Portée

Branche 23 : Google Agenda (ADR 0004).

- `CalendarPort` dans le domaine, adaptateur `GoogleCalendar` (REST, `fetch`) :
  - agenda principal, récurrences développées, pagination ;
  - fuseau du propriétaire à l'écriture ;
  - événements « journée entière » lus en heure locale ;
  - `If-Match` (etag) ;
  - un seul rafraîchissement du jeton sur 401.
- `CalendarService` :
  - agenda sur 1 à 14 jours ;
  - occupation d'une journée (événements avec horaire uniquement) ;
  - création et déplacement avec chevauchements signalés (durée conservée si la fin est omise) ;
  - modification et suppression ; identifiant par préfixe.
- Planning : les événements de l'agenda sont retirés du temps libre. Si Google est indisponible, le plan est produit et le signale.
- Outils IA : `calendar_agenda` automatique ; création, déplacement, modification et suppression soumis à confirmation par défaut. Le texte des événements est balisé `<untrusted>`, et la consigne système couvre désormais toutes les sources externes.
- `/agenda voir|ajouter|deplacer|supprimer`.
- Pas de copie des événements en base (lecture à la demande).
- Reporté, hors du périmètre demandé : copier un plan accepté dans l'agenda. Les rappels de début de bloc existent déjà.

## Tests ajoutés (8)
- Adaptateur (transport factice) : pagination, événements annulés ignorés, journée entière en heure locale, corps de création avec fuseau, `If-Match`, 412 donnant un conflit, 401 donnant un rafraîchissement puis une nouvelle tentative.
- Service : chevauchements (les événements « journée entière » sont exclus), durée conservée, validations, refus d'un etag périmé.
- Planning : événements soustraits du temps libre ; panne de l'agenda signalée dans le plan.
- Outils : texte balisé non fiable ; écriture en attente de confirmation sans effet immédiat.
- `/agenda` de bout en bout.

## Limites
- Aucun appel réel à Google, faute d'identifiants : l'adaptateur suit la documentation de l'API Calendar v3.
- Seul l'agenda principal est pris en compte.
