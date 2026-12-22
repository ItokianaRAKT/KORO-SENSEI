# Base de données

- **Production** : PostgreSQL ≥ 13, `DATABASE_URL=postgres://user:pass@host:5432/koro?sslmode=require`.
- **Développement local** : `DATABASE_URL=pglite:./data/pglite` (embarqué, sans serveur) ou `pglite:memory`. Un avertissement au démarrage rappelle que c'est réservé au développement.
- **Migrations** : appliquées automatiquement au démarrage, ou par `pnpm db:migrate`. Elles se trouvent dans `drizzle/` et sont générées par `pnpm db:generate` à partir de `src/db/schema.ts`. `0001_knowledge_search.sql` est écrite à la main (colonne `tsvector` générée).
- **Sauvegarde** : `pnpm backup` (`pg_dump`, format personnalisé, 14 fichiers conservés dans `BACKUP_DIR`). **Restauration** : `pnpm restore <fichier>` (`pg_restore` en une seule transaction ; arrêter le bot avant). Les outils client PostgreSQL sont requis.
- **Test contre un vrai serveur** : `TEST_DATABASE_URL=postgres://…/base_jetable pnpm test:pg`. Ce test supprime et recrée les schémas : n'utilise qu'une base dédiée.

## Tables du runtime
| Table | Rôle |
|---|---|
| `jobs` | Jobs persistants (ponctuels ou récurrents), `dedupe_key` unique, bail `lease_until` + `claim_id` |
| `job_runs` | Historique de chaque tentative (30 jours) |
| `notifications` | Outbox : `dedupe_key` unique ; états pending, sending, sent, failed |
| `processed_events` | Messages entrants déjà pris en charge (7 jours) |
| `settings`, `permissions`, `audit_log`, `pending_confirmations` | Réglages, autonomie, traçabilité |

Les tables métier sont décrites dans `DESIGN.md` §4.
