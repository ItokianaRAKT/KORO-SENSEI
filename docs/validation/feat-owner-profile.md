# Validation — `feat/owner-profile`

Date : 2026-12-22 21:46 EAT · base : `develop` (2f6093a)

## Commits

- `ccd6823` feat(ai): read the owner profile from OWNER_PROFILE alongside the personality

## Vérifications

- lint, typecheck, build : OK · Tests  225 passed | 2 skipped (227)
- Aucun schéma ni migration modifié : contrôle de migration sans objet.
- Test ajouté : le profil et la personnalité arrivent tous deux dans la conversation et dans le briefing.

## Portée

`OWNER_PROFILE` (`.env`) contient les informations du propriétaire ; `personality.txt` ou `PERSONALITY_TEXT` garde le ton. Le profil est facultatif, lu au démarrage et envoyé au fournisseur d'IA.

Non testé avec une vraie clé Gemini.
