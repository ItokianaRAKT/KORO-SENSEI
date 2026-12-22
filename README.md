# Koro-sensei

Assistant personnel sur Discord (messages privés et commandes slash), propulsé par Gemini. Il gère rappels, tâches, projets, objectifs, habitudes, engagements, planning, apprentissage, recherche et veille. Il prend aussi des initiatives : surveillance horaire de 07 h à 23 h, briefing à 07 h, bilan à 22 h, bilans de la semaine et du mois.

Il se connecte, en option, à Google Agenda, Google Tasks et Notion. Aucune autre intégration n'est prévue.

## Principes
- **Un seul utilisateur** : Koro ne répond qu'à son propriétaire.
- **Cloud uniquement** : pas d'agent local, donc aucun accès à ton PC, à tes fichiers ni à ton terminal.
- **Tu gardes la main** : chaque capacité de l'IA a un niveau, réglable avec `/autonomie`.
  - `auto` : Koro agit seul ;
  - `confirm` : il demande ta confirmation avant d'agir. C'est le niveau par défaut pour écrire dans l'agenda ou Notion, appliquer un planning, reprendre ses initiatives, et supprimer un souvenir, une connaissance, un rappel ou une veille ;
  - `propose` : il peut seulement suggérer.

  Chaque action demandée par l'IA est inscrite dans un journal d'audit.
- **Contenu externe non fiable** : le web, Notion et l'agenda sont signalés comme tels à l'IA, qui ne doit pas suivre d'instructions trouvées dedans.
- **Tes données restent dans ta base**, qui fait référence. L'agenda et Notion sont lus à la demande. Seules les tâches sont synchronisées, dans les deux sens et toutes les 10 min, avec une liste Google Tasks dédiée. Ce dont l'IA a besoin pour répondre est envoyé à Gemini.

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
4. Adapte `personality.txt` si tu veux changer le caractère de Koro. Ce fichier est suivi par Git : n'y mets aucune information personnelle. Koro ne le modifie jamais. Sans lui, Koro fonctionne avec un ton neutre. Tes informations personnelles (prénom, études, contraintes…) vont à part, dans `OWNER_PROFILE` du `.env` : Koro lit les deux. Ce texte est envoyé au fournisseur d'IA, n'y mets aucun secret.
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
  > ⚠️ Tant que l'écran de consentement Google est en mode « Testing », la connexion expire au bout de 7 jours. Pour la garder, passe-le en « In production ».
- **Notion** : `NOTION_TOKEN`, puis partage tes pages avec l'intégration.
- **Fuseau horaire** : `TIMEZONE` (`Indian/Antananarivo` par défaut).
- **Plafond d'IA** : `AI_DAILY_TOKEN_BUDGET` (2 millions de jetons par jour par défaut).

Les étapes détaillées sont dans `docs/integrations.md`.

## Données et hébergement
En local, les données sont dans `./data/pglite`. PGlite est réservé au développement et aux tests. Les migrations s'appliquent seules au démarrage. Pour un fonctionnement continu, même PC éteint, il faut un hébergement avec un processus permanent et PostgreSQL : voir `docs/operations.md`. Aucun hébergeur n'est encore choisi ; seules les offres réellement gratuites sont envisagées. Avec PostgreSQL, `pnpm backup` et `pnpm restore <fichier>` gèrent les sauvegardes.

## Développement
`pnpm verify` lance lint, TypeScript, tests et build. Les tests n'ont besoin d'aucune clé : Gemini, Discord, Google et Notion y sont simulés. `TEST_DATABASE_URL=postgres://… pnpm test:pg` vérifie sur un vrai PostgreSQL un scénario de bout en bout et les sauvegardes ; utilise une base jetable, car elle est effacée.

## Documentation
- `docs/DESIGN.md` : conception ; `docs/adr/` : décisions d'architecture.
- `docs/integrations.md` : Google et Notion.
- `docs/database.md` : base de données et migrations.
- `docs/operations.md` : hébergement, sauvegardes, coûts d'IA, diagnostic.
- `docs/validation/` : rapport de validation de chaque branche.
