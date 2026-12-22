# ADR 0002 — PostgreSQL comme base centrale ; PGlite pour le développement et les tests

Statut : accepté (21/12/2026). Remplace le choix SQLite de `DESIGN.md` v1.

## Contexte
La base est la source de vérité de toutes les données internes de Koro. L'hébergement n'est pas choisi et doit pouvoir être gratuit. Or la plupart des offres gratuites de calcul n'ont pas de disque persistant : un fichier SQLite y disparaîtrait au redéploiement.

## Options
| Option | Pour | Contre |
|---|---|---|
| SQLite fichier | Simple, synchrone | Lié au disque de l'hôte : ni centralisé ni portable entre hébergeurs |
| libSQL / Turso | Dialecte SQLite conservé | Écosystème d'hébergement restreint, dépendance de fait à un fournisseur |
| **PostgreSQL** | Standard, proposé par de nombreux hébergeurs (offres managées gratuites ou serveur auto-hébergé), indépendant du calcul, `pg_dump` | Asynchrone : refactorisation de tous les services |

## Décision
- **Production : PostgreSQL ≥ 13** via `DATABASE_URL=postgres://…` (pilote `node-postgres`, pool de 5 connexions). Le fournisseur de base n'est pas choisi.
- **Développement et tests : PGlite** (PostgreSQL compilé en WASM, embarqué). Même dialecte et mêmes migrations, sans serveur ni clé. `DATABASE_URL=pglite:./data/pglite`. Au démarrage, un avertissement explicite rappelle qu'il ne s'agit pas d'une base de production. SQLite n'est plus utilisé nulle part.
- Les migrations Drizzle partent d'une base unique (`0000_baseline`), car aucune donnée réelle n'existait. Elles sont sérialisées par un verrou consultatif quand deux instances démarrent ensemble.
- Recherche plein texte : colonne `tsvector` générée, configuration `simple`, accents repliés par `translate()`. C'est une fonction immuable, donc aucune extension n'est requise. Les mêmes tables de caractères sont utilisées côté TypeScript, et un test vérifie leur concordance.
- Embeddings : `bytea`, avec cosinus calculé en TypeScript (volume mono-utilisateur). pgvector reste possible plus tard, mais n'est pas requis.
- Horodatages en texte ISO-8601 UTC (`toISOString()`) : une seule représentation pour les deux pilotes, et l'ordre lexicographique suit l'ordre chronologique.
- **Transactions ambiantes** (`AsyncLocalStorage`) : dans `db.transaction(fn)`, toute requête faite via `db`, y compris par un autre service appelé par `fn`, rejoint la transaction. Une transaction imbriquée devient un savepoint. `detached()` sort le travail d'arrière-plan de la transaction.
- Sauvegardes : `pnpm backup` / `pnpm restore`, qui appellent `pg_dump` et `pg_restore`. Les sauvegardes du fournisseur managé s'ajoutent à celles-ci.

## Conséquences
- Tous les services, outils IA et commandes sont asynchrones. Les règles ESLint `no-floating-promises` et `no-misused-promises` détectent les `await` oubliés.
- Les tests unitaires tournent sur PGlite : un modèle migré par worker, puis un clone par test. `pnpm test:pg` (variable `TEST_DATABASE_URL`) rejoue le scénario de bout en bout et les sauvegardes sur un vrai serveur PostgreSQL.
- Coût à surveiller : le planificateur interroge la base au moins toutes les 30 s. Une base « serverless » facturée au temps actif (mise en veille après inactivité) resterait donc éveillée en permanence. Il faut en tenir compte dans le choix du fournisseur (voir ADR 0005).
