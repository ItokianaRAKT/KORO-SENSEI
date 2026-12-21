# Exploitation

## Ce dont Kuro a besoin pour tourner en continu (ADR 0005)
- **Un processus Node.js 24 permanent**, à cause de la connexion au Gateway Discord. Une plateforme uniquement « serverless », sans processus permanent, ne convient pas. Il faut environ 256 Mo de RAM, sans disque persistant.
- **Une base PostgreSQL ≥ 13** (`DATABASE_URL=postgres://…?sslmode=require`), sans extension. Le planificateur interroge la base toutes les 30 s au plus : une offre facturée au temps actif, avec mise en veille, ne s'endormira jamais.
- **Toute la configuration par variables d'environnement** (`.env.example`). `PERSONALITY_TEXT` remplace le fichier si l'hôte n'a pas de fichiers persistants.
- **Facultatif** : `PORT` sert `GET /healthz` (200 si Discord est connecté) pour les hôtes qui exigent un port HTTP.
- **Aucun hébergeur n'est choisi.** N'utilise que des offres réellement gratuites, sans essai ni crédit temporaire.

## Démarrage, arrêt, redéploiement
- Au démarrage : migrations (verrou consultatif), enregistrement des jobs récurrents, puis rattrapage des jobs manqués pendant l'arrêt. Chaque job manqué s'exécute une fois. Les routines en retard de plus de 3 h et les bilans en retard de plus de 12 h sont ignorés.
- **SIGTERM / SIGINT** : le job en cours se termine, puis tout se ferme proprement.
- **Deux processus en même temps** (redéploiement qui se chevauche) :
  - pas de double exécution des jobs ni des notifications (baux) ;
  - un même message privé ne reçoit qu'une réponse ;
  - après un crash, la reprise prend au plus 10 min pour un job et 2 min pour une notification.

## Sauvegardes
- `pnpm backup` (`pg_dump`, 14 fichiers conservés) et `pnpm restore <fichier>`. Il faut les outils client PostgreSQL.
- Les sauvegardes de l'hébergeur de la base s'ajoutent à celles-ci.
- Garde `ENCRYPTION_KEY` en lieu sûr : sans elle, les jetons Google sauvegardés sont illisibles (il suffit alors de reconnecter Google).

## Coûts d'IA
Plafond strict : `AI_DAILY_TOKEN_BUDGET` (2 M de jetons par jour par défaut ; 0 = sans plafond). Au-delà, Kuro le signale et n'appelle plus l'IA jusqu'au lendemain. `/dashboard` affiche la consommation du jour.

Appels faits par Kuro de lui-même, en plus de tes conversations :

| Source | Appels |
|---|---|
| Surveillance horaire | 0 dans la plupart des heures ; IA seulement en cas de situation grave ou de 3 signaux ou plus, **6 par jour au maximum** |
| Briefing et bilan du jour | 1 chacun |
| Bilan de la semaine / du mois | 1 par semaine / 1 par mois |
| Veilles | 1 résumé par veille et par exécution qui a des nouveautés |
| Conversation | 1 appel par tour, plus 1 par série d'outils ; extraction de mémoire : 1 par message si elle est activée |

Soit environ 2 à 8 appels automatiques par jour, plus tes échanges. Les quotas gratuits de Gemini changent régulièrement : vérifie-les sur Google AI Studio.

## Diagnostic
- `/dashboard` : jobs en échec, erreurs sur 24 h, dernier cycle de surveillance, état des intégrations.
- `/notifications historique` et `/autonomie voir`.
- Journaux JSON (pino) sur la sortie standard, niveau `LOG_LEVEL`. Ni jeton ni contenu de réponse d'API n'y est écrit.
