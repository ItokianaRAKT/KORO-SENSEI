# Validation — `feat/learning-paths`

Date : 2026-12-21 11:10 EAT · base : `develop` (57afe93)

## Commits

- `922e8f0` feat(ai): add schema-validated JSON completion helper
- `b4173b3` feat(learning): add paths, modules, steps, assessments and skill gaps tables
- `44fee46` feat(learning): generate paths, evaluate answers and schedule spaced reviews
- `ea7cb81` feat(discord): add /apprentissage command

## Vérifications

- Tests ciblés (`src/modules/learning src/interfaces/discord/commands/learning`) :
  - Test Files  2 passed (2)
  - Tests  6 passed (6)
- `pnpm verify` : OK (eslint: 0 problems · tsc --noEmit: 0 errors · build OK)
  - Test Files  29 passed (29)
  - Tests  132 passed (132)
- Migrations : 16 fichier(s) ; base vierge OK (38 tables) ; develop DB upgraded in place, probe row preserved
- Diff `develop...HEAD` relu :  13 files changed, 3115 insertions(+), 1 deletion(-)

## Périmètre

Parcours d'apprentissage générés par l'IA (sujet, objectif, niveau → 2 à 8 modules → 1 à 6 étapes avec explication et exercice), progression étape par étape (modules et parcours clos automatiquement), évaluations (question ouverte générée, réponse notée sur 100 avec correction), lacunes détectées, révisions espacées, outils IA (`learning_path_create`, `learning_status`, `learning_step_done`, `learning_quiz`, `learning_answer`) et commande `/apprentissage nouveau|liste|voir|etape|valider|quiz|repondre|revisions`. Ajout transverse : `askJson` (appel JSON validé par Zod).

## Décisions

- **Sorties IA validées par schéma.** Une structure de parcours, une question ou une évaluation invalide produit une erreur lisible (« Réessaie ») et **rien n'est enregistré**. Pas de parcours fictif de repli.
- **Répétition espacée.** Une réponse sous 70/100 crée les lacunes signalées (sans doublon de sujet), avec révision à J+1. Chaque révision réussie fait passer l'intervalle de 1 à 3, 7, 15 puis 31 jours ; au-delà de 30 jours, la lacune est résolue. Un échec ramène l'intervalle à 1 jour.
- Une question ne peut être répondue qu'une fois.
- `dueReviews()` n'inclut que les parcours actifs. La surveillance proactive s'en servira pour proposer les révisions.
- Coût : les appels sont `purpose=analysis` et bornés en tokens de sortie (4000 pour la structure, 400 pour la question, 800 pour l'évaluation).

## Cas couverts

Création structurée et parcours complet jusqu'à la fin ; sortie IA invalide ou non JSON → rien d'enregistré ; évaluation, lacune, unicité de réponse, révision due à J+1, intervalles 3 → 7 → 15 → 31 puis résolution ; échec de révision → retour à 1 jour ; parcours en pause exclu des révisions ; commande complète.

## Limites connues

- La qualité pédagogique dépend du modèle. Les prompts sont fonctionnels et n'ont pas été affinés sur des réponses réelles (pas de clé disponible).
