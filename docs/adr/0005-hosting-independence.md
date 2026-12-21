# ADR 0005 — Indépendance vis-à-vis de l'hébergeur

Statut : accepté (21/12/2026). Aucun hébergeur n'est choisi ; la comparaison se fera séparément.

## Exigences imposées à l'hébergement (calcul)
- **Processus persistant** (connexion WebSocket sortante au Gateway Discord, timers). Une plateforme uniquement « serverless », sans processus permanent, ne convient pas.
- Node.js 24, environ 256 Mo de RAM, aucun disque persistant requis.
- Aucun trafic entrant requis. Le port `PORT` (`/healthz`) est facultatif, et un rappel OAuth ne sera nécessaire que si l'on choisit la redirection web (ADR 0004).
- Redémarrage automatique. Les jobs manqués sont rattrapés au redémarrage (ADR 0003).
- Toute la configuration passe par des variables d'environnement. La personnalité peut être fournie par `PERSONALITY_TEXT`.

## Exigences pour la base
- PostgreSQL ≥ 13, joignable en TLS, sans extension.
- Elle doit tolérer une activité continue : le planificateur interroge la base au moins toutes les 30 s. Une offre facturée au temps de calcul actif, avec mise en veille, consommerait son quota en continu.

## Règles
- Pas de crédits temporaires ou d'essais présentés comme gratuits ; aucune inscription ni moyen de paiement à ce stade.
- Aucun code propre à un fournisseur dans l'application.
