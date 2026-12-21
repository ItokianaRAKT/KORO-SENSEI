# ADR 0003 — Runtime sûr avec plusieurs processus sur la même base

Statut : accepté (21/12/2026)

## Contexte
Hébergeur inconnu : un redéploiement peut faire coexister l'ancien et le nouveau processus quelques secondes ou minutes, et un processus peut être tué sans arrêt propre. La v1 relançait au démarrage *tous* les jobs `running` et les notifications `sending`. Ce n'est correct qu'avec un seul processus.

## Décision
- **Jobs** : réclamation atomique par compare-and-set (`status` + `claim_id` lus) qui pose un **bail** (`lease_until`, 10 min) et un `claim_id` aléatoire. Un job `running` dont le bail a expiré est considéré comme abandonné et repris. Seul le détenteur du `claim_id` peut le conclure. Chaque tentative est historisée dans `job_runs` (30 jours).
- **Notifications** : même modèle. Pendant `sending`, `next_attempt_at` sert de bail (2 min, au-delà du délai d'envoi de 30 s). Une reprise réutilise la même clé d'idempotence (nonce Discord).
- **Messages entrants** : `processed_events` — seul le premier processus qui réclame `discord:<message id>` répond. Les interactions (commandes slash, boutons) sont déjà acquittées une seule fois par Discord, et les confirmations se résolvent de façon atomique.
- **Arrêt propre** (SIGTERM) : le job en cours se termine avant la fermeture, donc aucun bail n'est laissé.

## Garanties et limites
- Un job n'est jamais exécuté par deux processus en même temps tant qu'il respecte son bail. Après un crash, il est repris au plus tard 10 min après (`LEASE_MS`). Un job qui dépasserait son bail peut être relancé : les gestionnaires restent idempotents (clés de déduplication par occurrence).
- Livraison des notifications : au moins une fois, sans double envoi dans la fenêtre du nonce Discord (quelques minutes). Au-delà, un doublon reste possible après un crash pendant l'envoi, mais rien n'est perdu silencieusement.
- Il n'y a pas d'élection de leader : on vise un seul processus en régime normal, et le chevauchement pendant un déploiement est toléré.
