# Validation — `feat/security-permissions`

Date : 2026-12-21 10:27 EAT · base : `develop` (c6d2a73)

## Commits

- `9daf858` feat(security): add permissions, audit log and confirmation tables
- `d80f82a` feat(security): add owner check, permission levels, audit and confirmations
- `5d2bdcb` feat(security): add action gate combining permissions, confirmations and audit

## Vérifications

- Tests ciblés (`src/security`) :
  - Test Files  1 passed (1)
  - Tests  7 passed (7)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  4 passed (4)
  - Tests  22 passed (22)
- Migrations : 2 fichier(s) ; base vierge OK (6 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  11 files changed, 568 insertions(+)

## Périmètre

Vérification propriétaire, permissions par capacité (`auto | propose | confirm`), journal d'audit, confirmations en attente, et `ActionGate`, point de contrôle unique de toute action initiée par Kuro.

## Décisions

- Chaque module **déclare** ses capacités avec un niveau par défaut (`register`). Une capacité inconnue vaut `confirm` (sûr par défaut).
- Sémantique des niveaux :
  - `auto` : Kuro agit ;
  - `propose` : Kuro peut seulement suggérer, il ne peut pas exécuter l'action, même après accord (le propriétaire agit lui-même ou relève le niveau) ;
  - `confirm` : une confirmation en attente est créée et l'action n'est exécutée qu'après un « oui » explicite.
- Les commandes slash tapées par le propriétaire sont des actions de l'utilisateur : elles ne passent pas par la passerelle, mais elles sont auditées par les modules.
- La résolution d'une confirmation est atomique (`UPDATE … WHERE status='pending' RETURNING`) : un double clic ne l'exécute qu'une fois. Expiration par défaut : 24 h.

## Cas couverts

Propriétaire seul accepté (et refus si l'ID n'est pas configuré) ; défauts, surcharge et capacité inconnue ; validation des niveaux ; passerelle (3 issues, audit) ; résolution unique, expiration, ID inconnu.

## Limites connues

Aucune.
