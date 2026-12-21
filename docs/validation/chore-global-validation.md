# Validation — `chore/global-validation`

Date : 2026-12-21 16:39 EAT · base : `develop` (6724ce1)

## Commits

- `a85de6f` fix(scheduler): keep missed recurring runs across restarts
- `28db691` test(e2e): a full day across a process restart through the real composition root
- `4ec17c5` fix(config): treat an empty PORT as unset so .env.example works as is
- `4ba8c2e` test(discord): check every slash command against Discord's limits
- `5d28dd1` docs: README with local setup, operations guide with hosting needs, backups and AI costs
- `b2e35df` fix(config): type the PORT coercion input for the type checker

## Vérifications

- `pnpm verify` : OK (eslint : 0 problème · tsc --noEmit : 0 erreur · build OK)
  - Test Files  59 passed | 1 skipped (60)
  - Tests  220 passed | 2 skipped (222)
- Migrations : 6 fichier(s) ; base vierge PGlite OK (44 tables) ; base PGlite créée par develop puis migrée en place par cette branche, ligne témoin conservée
- PostgreSQL réel (`pnpm test:pg`, serveur jetable) :
  - Tests  2 passed (2)
- Diff `develop...HEAD` relu :  9 files changed, 194 insertions(+), 3 deletions(-)

## Portée

Branche 30 : validation globale.

### Défauts trouvés et corrigés
1. **Planificateur : rattrapage perdu au redémarrage** (`fix(scheduler)`, critique). `jsonb` ne conserve pas l'ordre des clés. La comparaison de récurrence par `JSON.stringify` voyait donc un changement à chaque démarrage et replaçait le prochain passage après l'heure courante : un job récurrent dû pendant l'arrêt (rappel récurrent, cycle de surveillance, routine) était sauté au lieu d'être rattrapé. Le défaut a été introduit par le passage à PostgreSQL et le scénario de bout en bout l'a révélé. La correction compare les formes canoniques (clés triées). Le test de non-régression échoue sans le correctif.
2. **Configuration : `.env.example` copié tel quel était refusé** (`fix(config)`). `PORT=` vide devenait 0. Une valeur vide signifie désormais « non défini », et un test valide `.env.example` sans modification.

### Ajouts
- **Scénario de bout en bout « une journée »** (`tests/integration/day-in-the-life.test.ts`), avec la vraie composition des services :
  - message privé : l'IA utilise ses outils, puis propose un événement validé par le bouton de confirmation ;
  - briefing avec l'agenda ;
  - surveillance horaire ;
  - crash à midi et redémarrage d'un nouveau processus sur la même base ;
  - rappel, tâche en retard détectée, bilan du soir, `/dashboard`.
  - Vérifié : chaque message une seule fois, les 17 créneaux de 07 à 23 exactement, aucun job en échec.
- **Contrat Discord** : toutes les commandes slash respectent les limites de Discord (noms, descriptions, options, choix, taille).
- **Démarrage de l'application compilée** (`node dist/app/main.js`) :
  - sans configuration : message clair listant les variables manquantes ;
  - avec de faux identifiants : migrations appliquées depuis `dist`, services construits, seul le jeton Discord est refusé.
- **Recherche de secrets versionnés** : aucun (`.env` et `personality.txt` sont ignorés par Git).
- **Documentation** : `README.md` (essai en local), `docs/operations.md` (besoins d'hébergement, redéploiement, sauvegardes, coûts d'IA, diagnostic), statut de `DESIGN.md`.

### Non vérifié faute de clés
Connexion réelle à Discord, Gemini, Google et Notion : tous sont simulés selon leur documentation. Le premier lancement réel par le propriétaire est donc le premier essai de bout en bout avec les vrais services.
