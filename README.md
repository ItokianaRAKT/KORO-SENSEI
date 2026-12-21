# Kuro-sensei

Assistant personnel sur Discord (messages privés et commandes slash), propulsé par Gemini. Il gère rappels, tâches, projets, objectifs, habitudes, engagements, planning, apprentissage, recherche et veille. Il prend aussi des initiatives : surveillance horaire de 07 h à 23 h, briefing à 07 h, bilan à 22 h, bilans de la semaine et du mois.

Il se connecte, en option, à Google Agenda, Google Tasks et Notion.

Architecture : `docs/DESIGN.md`, décisions dans `docs/adr/`. Intégrations : `docs/integrations.md`. Base de données : `docs/database.md`. Exploitation : `docs/operations.md`.

## Essayer en local
Prérequis : Node.js 24 et pnpm 9. Aucune base de données à installer : en local, Kuro utilise PGlite, un PostgreSQL embarqué.

1. Crée une application Discord (discord.com/developers) :
   - ajoute-lui un bot et copie son token (`DISCORD_TOKEN`) et l'Application ID (`DISCORD_APP_ID`) ;
   - invite le bot sur un serveur où tu es.
2. Récupère ton identifiant Discord (`DISCORD_OWNER_ID`) : active le mode développeur, puis clic droit sur ton nom → « Copier l'identifiant ». Kuro ne répond qu'à ce compte.
3. Crée une clé Gemini sur Google AI Studio (`GEMINI_API_KEY`).
4. Écris ton `personality.txt` à la racine. Ce fichier est à toi : il est hors Git et Kuro ne le modifie jamais.
5. Puis :
   ```bash
   cp .env.example .env      # renseigne au moins les 4 valeurs ci-dessus
   pnpm install
   pnpm register-commands    # à refaire quand des commandes changent
   pnpm dev
   ```
6. Écris à Kuro en message privé, ou tape `/help`.

Les données sont dans `./data/pglite`. Pour un fonctionnement continu, même PC éteint, il faut un hébergement avec un processus permanent et PostgreSQL : voir `docs/operations.md`.

## Développement
`pnpm verify` lance lint, TypeScript, tests et build. Les tests n'ont besoin d'aucune clé : Gemini, Discord, Google et Notion y sont simulés. `TEST_DATABASE_URL=postgres://… pnpm test:pg` rejoue les tests sur un vrai PostgreSQL ; utilise une base jetable, car elle est effacée.
