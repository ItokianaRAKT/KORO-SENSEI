# Validation — `feat/notifications`

Date : 2026-12-21 10:41 EAT · base : `develop` (77c607d)

## Commits

- `01b87be` feat(core): allow deleting a setting
- `f6fb7b3` feat(notifications): add outbox table and idempotency key to the Notifier port
- `6eb5bd4` feat(notifications): deliver through an outbox with retries, timeout, recovery and pause
- `3ccab3d` feat(notifications): wire the outbox, Discord nonce dedupe and /notifications

## Vérifications

- Tests ciblés (`src/runtime/notifications src/interfaces/discord/commands`) :
  - Test Files  2 passed (2)
  - Tests  8 passed (8)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  11 passed (11)
  - Tests  66 passed (66)
- Migrations : 6 fichier(s) ; base vierge OK (11 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  22 files changed, 1128 insertions(+), 11 deletions(-)

## Périmètre

Outbox `notifications` (`dedupe_key` UNIQUE), machine d'états `pending → sending → sent | pending (reprise) | failed`, reprises avec délai croissant (6 tentatives au maximum), délai d'expiration de l'envoi (30 s), récupération des envois interrompus au démarrage, pause et reprise (durée facultative), historique, tâche de vidage chaque minute, nonce Discord, commande `/notifications historique|pause|reprendre`.

## Garanties et limites de livraison

Une contrainte UNIQUE n'est **pas** une garantie « exactement une fois ». Le mécanisme réel :

1. **Unicité logique.** `enqueue` est idempotent : une même `dedupe_key` (ex. `reminder:<id>:<occurrence>`) ne crée qu'une ligne.
2. **Réservation atomique.** `pending → sending` par `UPDATE … WHERE status='pending'` : deux vidages concurrents n'envoient pas la même ligne.
3. **Idempotence côté transport.** Chaque envoi porte une clé dérivée de l'ID de notification. Discord la reçoit en `nonce` avec `enforce_nonce` : si le même nonce est renvoyé, Discord **renvoie le message existant au lieu d'en créer un nouveau**.
4. **Interruption.** Une ligne restée `sending` après un crash repasse en `pending` au démarrage, puis est renvoyée avec la même clé.
5. **Transport bloqué.** Au bout de 30 s, l'envoi est traité comme une erreur et relancé avec la même clé. La file n'est jamais bloquée.
6. **Journalisation.** Chaque tentative est journalisée (ID, clé, type, numéro de tentative) et la dernière erreur est conservée sur la ligne (visible dans `/notifications historique`).

**Limite Discord documentée.** Le nonce n'est vérifié que pendant **quelques minutes** (durée non contractuelle). Si le processus meurt après la remise par Discord mais avant l'écriture `sent`, et redémarre au-delà de cette fenêtre, le message peut être **remis deux fois**. À l'inverse, aucun message n'est jamais perdu silencieusement : il est soit `sent`, soit encore en file, soit `failed` avec son erreur. Choix assumé : un doublon rare vaut mieux qu'un rappel perdu.

Les messages longs découpés en plusieurs fragments utilisent un nonce par fragment (`<clé>-<n>`).

## Décisions

- Pause = mise en attente, pas suppression : les notifications partent à la reprise ou à l'échéance.
- `SettingsService.delete` ajouté : une valeur JSON `null` n'est pas stockable dans `settings.value NOT NULL`.

## Cas couverts

Double enqueue → un envoi ; absence de transport puis rattachement ; erreur transport, délai de reprise, puis échec définitif après 6 tentatives ; crash après remise et avant `sent`, puis redémarrage → aucun doublon grâce à la clé ; transport bloqué → délai dépassé → reprise ; pause avec échéance, pause illimitée et reprise ; commande (historique, pause, reprise) ; tâche de vidage planifiée.

## Limites connues

- Fenêtre de dédoublonnage Discord limitée (voir ci-dessus).
