# Validation — `docs/readme-decisions`

Date : 2026-12-22 11:08 EAT · base : `develop` (46eaa1e)

## Commits

- `0d58834` docs: document principles, autonomy levels and limits in the README

## Vérifications

- lint, typecheck, build : OK · Tests  224 passed | 2 skipped (226)
- Aucun code ni migration modifié. Affirmations du README comparées au code et aux ADR 0001 à 0005.

## Portée

README : principes (propriétaire unique, cloud uniquement, niveaux d'autonomie, contenu externe, propriété des données), mode « Testing » de Google, fuseau horaire, hébergement non choisi, portée réelle de `pnpm test:pg`.

Non traité : `src/ai/personality.ts` renvoie vers `docs/setup.md`, qui n'existe pas ; `package.json` accepte Node ≥ 22 alors que la documentation demande Node 24.
