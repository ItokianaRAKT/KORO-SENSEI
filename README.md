# Koro-sensei

Assistant personnel sur Discord (messages privés et commandes slash), propulsé par Gemini. Il gère rappels, tâches, projets, objectifs, habitudes, engagements, planning, apprentissage, recherche et veille. Il prend aussi des initiatives : surveillance horaire de 07 h à 23 h, briefing à 07 h, bilan à 22 h, bilans de la semaine et du mois.

Il se connecte, en option, à Google Agenda, Google Tasks et Notion.

## Commandes
En message privé, écris simplement ce que tu veux. Les commandes slash donnent un accès direct :

| Domaine | Commandes |
|---|---|
| Organisation | `/rappels` `/taches` `/projets` `/objectifs` `/habitudes` `/engagements` `/planning` |
| Apprentissage | `/apprentissage` `/defis` `/connaissances` |
| Recherche et décisions | `/recherche` `/veille` `/decisions` |
| Suivi | `/dashboard` `/routines` `/bilan` `/notifications` |
| Intégrations | `/integrations` `/agenda` `/notion` |
| Contrôle | `/autonomie` (ce que Koro peut faire seul) `/memoire` (ce qu'il sait de toi) `/reset` `/help` |

## Essayer en local
Prérequis : Node.js 24 et pnpm 9. Aucune base de données à installer : en local, Koro utilise PGlite, un PostgreSQL embarqué.

1. Crée une application Discord (discord.com/developers) :
   - ajoute-lui un bot et copie son token (`DISCORD_TOKEN`) et l'Application ID (`DISCORD_APP_ID`) ;
   - invite le bot sur un serveur où tu es.
2. Récupère ton identifiant Discord (`DISCORD_OWNER_ID`) : active le mode développeur, puis clic droit sur ton nom → « Copier l'identifiant ». Koro ne répond qu'à ce compte.
3. Crée une clé Gemini sur Google AI Studio (`GEMINI_API_KEY`).
4. Écris ton `personality.txt` à la racine. Ce fichier est à toi : il est hors Git et Koro ne le modifie jamais.
5. Puis :
   ```bash
   cp .env.example .env      # renseigne au moins les 4 valeurs ci-dessus
   pnpm install
   pnpm register-commands    # à refaire quand des commandes ou leurs descriptions changent
   pnpm dev
   ```
6. Écris à Koro en message privé, ou tape `/help`.

## Options
À renseigner dans `.env`, dont chaque variable est expliquée dans `.env.example` :
- **Recherche web et veille** : `TAVILY_API_KEY`.
- **Google Agenda et Google Tasks** : `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` et `ENCRYPTION_KEY`, puis `/integrations connecter-google`.
- **Notion** : `NOTION_TOKEN`, puis partage tes pages avec l'intégration.
- **Plafond d'IA** : `AI_DAILY_TOKEN_BUDGET` (2 millions de jetons par jour par défaut).

Les étapes détaillées sont dans `docs/integrations.md`.

## Données et hébergement
En local, les données sont dans `./data/pglite`. Les migrations s'appliquent seules au démarrage. Pour un fonctionnement continu, même PC éteint, il faut un hébergement avec un processus permanent et PostgreSQL : voir `docs/operations.md`. Avec PostgreSQL, `pnpm backup` et `pnpm restore <fichier>` gèrent les sauvegardes.

## Développement
`pnpm verify` lance lint, TypeScript, tests et build. Les tests n'ont besoin d'aucune clé : Gemini, Discord, Google et Notion y sont simulés. `TEST_DATABASE_URL=postgres://… pnpm test:pg` rejoue les tests sur un vrai PostgreSQL ; utilise une base jetable, car elle est effacée.

## Documentation
- `docs/DESIGN.md` : conception ; `docs/adr/` : décisions d'architecture.
- `docs/integrations.md` : Google et Notion.
- `docs/database.md` : base de données et migrations.
- `docs/operations.md` : hébergement, sauvegardes, coûts d'IA, diagnostic.
- `docs/validation/` : rapport de validation de chaque branche.
