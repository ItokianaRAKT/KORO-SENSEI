# Kuro-sensei — Conception initiale

Statut : **en vigueur** ; branches 1 à 30 livrées le 21/12/2026 (rapports dans `docs/validation/`), architecture révisée le 21/12/2026 par la correction d'architecture (voir `docs/architecture/audit-2026-12-21.md` et `docs/adr/`). Les ADR priment sur ce document en cas de divergence.

**Décisions définitives** : cloud uniquement, sans agent local (ADR 0001) ; PostgreSQL comme base centrale, PGlite pour le développement et les tests (ADR 0002) ; runtime sûr avec plusieurs processus (ADR 0003) ; intégrations limitées à Google Calendar, Google Tasks et Notion (ADR 0004) ; aucun hébergeur choisi, architecture indépendante de l'hébergeur (ADR 0005).

## 1. État actuel

- Dépôt neuf : `/home/itokianarakt/Projets/kuro-sensei`, `git init` sur `main`, aucun commit.
- Environnement : Node 24.18 (LTS), npm 11, pnpm 9.15, git 2.56, sqlite3 3.51.
- Aucun travail existant à préserver.
- Attention : `Africa/Antananarivo` n'existe pas dans la base IANA (repli silencieux en UTC). Le fuseau correct est `Indian/Antananarivo`, et une zone invalide est refusée au démarrage.
  Le planificateur n'utilisera **jamais** l'heure locale système : tout calcul passe par le fuseau configuré.

## 2. Architecture

Architecture hexagonale légère : un cœur métier sans dépendance d'interface, des adaptateurs autour.

```
           ┌────────────── interfaces ──────────────┐
           │  Discord (DM + slash) — seule interface │
           └───────────────┬─────────────────────────┘
                           │ appelle uniquement des services
┌──────────────────────────▼──────────────────────────────────┐
│ app/  (composition root : câble tout, démarre/arrête)       │
├─────────────────────────────────────────────────────────────┤
│ ai/orchestrator  ← tool registry ← outils exposés par       │
│                                    chaque module métier     │
│ ai/provider (interface LLM + embeddings) → Gemini           │
│ research/ (SearchProvider → Tavily)                         │
│ integrations/ (ports Calendar, TaskList, Notion → Google,   │
│   Notion) — branches 22-25                                  │
├─────────────────────────────────────────────────────────────┤
│ modules métier : memory, knowledge, projects, goals/tasks,  │
│ habits, commitments, planning, learning, challenges,        │
│ research, watch, decisions, reviews                         │
├─────────────────────────────────────────────────────────────┤
│ runtime : jobs (planificateur persistant), notifications    │
│ (outbox), monitoring (cycle horaire + détecteurs), routines,│
│ inbox (messages entrants traités une fois)                  │
├─────────────────────────────────────────────────────────────┤
│ core : config (Zod), logger, erreurs, clock, permissions,   │
│ audit, db (Drizzle + PostgreSQL/PGlite), migrations, backup │
└─────────────────────────────────────────────────────────────┘
```

Règles :
- Un module métier = `schema.ts` (tables) + `service.ts` (logique) + `tools.ts` (outils IA) + tests.
- Discord ne contient aucune logique : il parse, vérifie le propriétaire, appelle un service, formate.
- Les notifications sortent par un port `Notifier` ; Discord en est une implémentation.
- Le temps passe par un `Clock` injectable (tests déterministes, rattrapage, fuseau).
- Toute action passe par `permissions.check(capability)` → `auto | propose | confirm`, et est écrite dans `audit_log`.
- Contenu web/recherche : encapsulé et marqué « donnée non fiable » avant d'entrer dans un prompt ; jamais d'outil sensible déclenché sur sa seule base.

### Choix techniques

| Besoin | Choix | Raison |
|---|---|---|
| Base | PostgreSQL (`pg`) + Drizzle ; PGlite en dev/tests | base cloud centrale, indépendante de l'hébergeur de calcul (ADR 0002) |
| Fuseau / DST | `luxon` | calcul fiable d'heures murales dans un fuseau nommé |
| Logs | `pino` | JSON structuré, standard |
| Planification | table `jobs` maison + un seul timer, baux | persistance, rattrapage, idempotence, plusieurs processus (ADR 0003) ; `node-cron` n'offre rien de cela |
| Recherche sémantique | embeddings en `bytea` + cosinus en JS | volume mono-utilisateur ; pgvector possible au-delà |
| Recherche texte | `tsvector` généré (config `simple`, accents repliés) | intégré, sans extension |
| Tests | Vitest, PGlite migré (clone par test), `FakeClock`, `FakeLLM` ; `pnpm test:pg` sur un vrai serveur | sans réseau ni clé |

## 3. Arborescence cible

```
kuro-sensei/
├─ src/
│  ├─ app/            main.ts, container.ts (composition), shutdown
│  ├─ core/           config/, logger.ts, errors.ts, clock.ts, ids.ts
│  ├─ db/             client.ts, schema.ts (réexporte les schémas modules), backup.ts
│  ├─ security/       owner.ts, permissions.ts, audit.ts, confirmations.ts
│  ├─ ai/
│  │  ├─ provider/    types.ts (LLM + Embeddings), anthropic.ts, fake.ts
│  │  ├─ orchestrator.ts, tools.ts (registre), personality.ts, context.ts
│  ├─ modules/
│  │  ├─ memory/ knowledge/ projects/ goals/ tasks/ habits/ commitments/
│  │  ├─ planning/ learning/ challenges/ research/ watch/ decisions/ reviews/
│  │  └─ <module>/{schema,service,tools}.ts + *.test.ts
│  ├─ runtime/        jobs/ (store, runner), notifications/ (outbox, notifier),
│  │                  monitoring/ (cycle, detectors/), routines/
│  └─ interfaces/discord/  client.ts, dm.ts, commands/<cmd>.ts, notifier.ts
├─ drizzle/           migrations SQL générées
├─ scripts/           backup.ts, restore.ts, register-commands.ts
├─ tests/integration/
├─ docs/              DESIGN.md, setup.md, discord.md, capabilities.md,
│                     commands.md, autonomy.md, maintenance.md, validation/
├─ personality.txt    (gitignoré, fourni par le propriétaire)
├─ .env.example  .gitignore  package.json  tsconfig.json  eslint.config.js
└─ vitest.config.ts  drizzle.config.ts
```

## 4. Modèle de données initial

Colonnes communes : `id` (text, ULID), `created_at`, `updated_at` (ISO UTC). Statuts en enums textuels validés par Zod.

**Socle**
- `settings` (key, value JSON) — horaires routines, fuseau, pauses.
- `permissions` (capability, level: auto|propose|confirm).
- `audit_log` (at, actor: user|kuro|system, action, capability, target_type, target_id, payload, result).
- `pending_confirmations` (id, action, payload, status, expires_at).

**Conversation / IA**
- `conversations` (id, channel, started_at) · `messages` (conversation_id, role, content, tool_calls, tokens_in/out, at).
- `ai_calls` (at, purpose: chat|analysis|summary|embedding, model, tokens, cost_estimate) — suivi des coûts.

**Mémoire personnelle** (décrit l'utilisateur)
- `memories` (kind: profile|preference|ambition|event|skill|difficulty|project_info|other, content, importance, source: conversation|explicit|inferred, source_ref, valid_from, superseded_by, deleted_at, embedding BLOB).

**Connaissances** (informations utiles)
- `knowledge_items` (type: note|idea|concept|resource|link|summary, title, body, url, category, embedding) · `tags` · `knowledge_tags` · liens `project_id` / `learning_path_id` nullables. FTS5 virtuelle.

**Gestion personnelle**
- `projects` (title, description, status: active|paused|archived|done, priority, due_at, last_activity_at) · `project_steps` · `project_notes` · `project_events` (historique).
- `goals` (title, horizon: short|medium|long, status, due_at, project_id?).
- `tasks` (title, parent_id?, project_id?, goal_id?, priority, status: todo|doing|done|cancelled, due_at, estimate_min, done_at).
- `habits` (title, frequency JSON {type: daily|weekly|custom, ...}, active) · `habit_logs` (habit_id, date, note).
- `commitments` (description, context, counterpart?, due_at, status: open|done|cancelled|late).
- `availability` (weekday, start, end) + `availability_exceptions` · `plans` (date, kind: daily|weekly, content JSON, status: proposed|accepted|rejected).

**Runtime**
- `jobs` (id, type, run_at UTC, recurrence JSON?, payload, status: pending|running|done|failed|cancelled, attempts, last_error, lease_until, claim_id, dedupe_key UNIQUE) · `job_runs` (historique des tentatives).
- `processed_events` (key, at) — messages entrants déjà pris en charge.
- `reminders` (message, run_at, recurrence?, target_type?, target_id?, status: active|paused|done|deleted).
- `notifications` (dedupe_key UNIQUE, kind, content, status: pending|sent|failed, attempts, sent_at, error) — l'unicité de `dedupe_key` garantit « jamais deux fois ».
- `monitor_cycles` (slot UNIQUE ex. `2026-12-21T09`, started_at, finished_at, findings_count, ai_calls).
- `detections` (detector, subject_type, subject_id, fingerprint UNIQUE, severity, decision: ignore|notify|propose|act, handled_at, cooldown_until).

**Apprentissage / défis**
- `learning_paths` (subject, goal, level_initial, status) · `learning_modules` (path_id, order, title, status) · `learning_steps` · `assessments` (step_id?, question, answer, score, feedback, at) · `skill_gaps` (path_id, topic, severity, next_review_at).
- `challenges` (category, title, description, difficulty, estimate_min, due_at, status, result, score, path_id?).

**Recherche / décisions / bilans**
- `research_runs` (query, results JSON, summary, sources JSON, at).
- `watch_topics` (query, frequency, last_run_at, active) · `watch_hits` (topic_id, url UNIQUE par topic, title, summary, notified).
- `decisions` (question, options JSON, analysis, choice, reasons, review_at, outcome).
- `reviews` (period: day|week|month, period_start, content, metrics JSON) — UNIQUE(period, period_start).

## 5. Branches, dans l'ordre

Branche d'intégration : `develop` (merge `--no-ff` après validation) ; `main` reçoit `develop` aux jalons. *(à confirmer)*

| # | Branche | Contenu | Dépend de |
|---|---|---|---|
| 1 | `feat/project-foundation` | TS strict, ESLint, Vitest, config Zod + `.env.example`, logger, erreurs, clock, DB + migrations, backup/restore, `.gitignore` | — |
| 2 | `feat/security-permissions` | owner guard, permissions par capacité, audit log, confirmations en attente | 1 |
| 3 | `feat/ai-provider` | interfaces LLM/embeddings, adaptateur réel, `FakeLLM`, suivi `ai_calls` | 1 |
| 4 | `feat/ai-conversation` | chargement `personality.txt`, registre d'outils, boucle tool-calling, contexte récent, erreurs | 2, 3 |
| 5 | `feat/discord-interface` | DM propriétaire, refus des autres, routage vers l'orchestrateur, `/help`, `DiscordNotifier` | 4 |
| 6 | `feat/job-scheduler` | table `jobs`, timer unique, rattrapage au démarrage, idempotence, retries | 1 |
| 7 | `feat/notifications` | outbox, dédoublonnage, retries, historique, pause | 5, 6 |
| 8 | `feat/reminders` | rappels ponctuels/récurrents, `/rappels`, rattrapage des manqués | 7 |
| 9 | `feat/personal-memory` | mémoire, extraction auto filtrée, doublons/contradictions, sémantique, `/memoire` | 4 |
| 10 | `feat/knowledge-base` | bibliothèque, tags, FTS + sémantique, `/connaissances` | 9 (embeddings partagés) |
| 11 | `feat/project-management` | projets, étapes, notes, historique, `/projets` | 4 |
| 12 | `feat/goals-tasks` | objectifs, tâches/sous-tâches, `/objectifs`, `/taches` | 11 |
| 13 | `feat/habits` | habitudes, logs, séries, stats, `/habitudes` | 4 |
| 14 | `feat/commitments` | engagements + rappels liés, `/engagements` | 8 |
| 15 | `feat/scheduling` | disponibilités, charge, conflits, plans jour/semaine (propositions) | 12, 14 |
| 16 | `feat/learning-paths` | parcours, évaluations, lacunes, révisions, `/apprentissage` | 10 |
| 17 | `feat/challenges` | défis, évaluation, stats | 16 |
| 18 | `feat/research` | recherche web, résumé, sources, contenu non fiable isolé | 4 |
| 19 | `feat/watch-topics` | veille persistante via jobs, `/veille` | 18, 7 |
| 20 | `feat/decisions` | analyse d'options, suivi des résultats | 18, 9 |
| 21 | `feat/proactive-monitoring` | cycle horaire 07–23 (17 créneaux), détecteurs déterministes, escalade IA ciblée, cooldowns — **adapté à l'asynchrone** | 7, 12–15, 19 |
| R | `refactor/cloud-architecture` | **correction d'architecture** : PostgreSQL, services asynchrones, baux, inbox, `/healthz`, ADR | 1–20 |
| 22 | `feat/integrations-foundation` | coffre de secrets chiffré, OAuth 2.0 Google (PKCE, rafraîchissement, révocation), client HTTP (retries, quotas, pagination), erreurs normalisées, `/integrations` | R |
| 23 | `feat/google-calendar` | port `CalendarPort` : lecture des événements et disponibilités, CRUD avec détection des conflits ; le planning retire les événements du temps libre. Copier un plan accepté dans l'agenda est reporté (les rappels de bloc existent déjà) | 22, 15 |
| 24 | `feat/google-tasks` | port `TaskListPort`, `external_links`, synchronisation et réconciliation périodique | 22, 12 |
| 25 | `feat/notion` | port `NotionPort` : recherche, lecture, création et modification de pages, requêtes de sources de données, entrées ; contenu non fiable | 22, 10 |
| 26 | `feat/daily-routines` | briefing 07:00, bilan 22:00 configurables (incluent l'agenda s'il est connecté) | 21, 23 |
| 27 | `feat/reviews` | bilans jour/semaine/mois, rétrospectives, `/bilan` | 26 |
| 28 | `feat/autonomy-controls` | `/autonomie`, suspension initiatives/notifications, réglage des permissions (y compris les capacités d'intégration) | 21, 22 |
| 29 | `feat/dashboard` | `/dashboard` (agrège les services et l'état des intégrations) | 27 |
| 30 | `chore/global-validation` | tests de bout en bout, redémarrage, coûts IA, docs finales | tout |

Les branches 22 à 25 mettent en œuvre les intégrations exigées par les décisions définitives (ADR 0004). Elles précèdent les routines, parce que le briefing et le planning dépendent de l'agenda. Les fonctionnalités prévues pour les anciennes branches 22 à 26 sont inchangées ; seuls leurs numéros changent.

Chaque branche livre sa commande slash et ses outils IA : pas de commande-coquille anticipée.

## 6. Graphe de dépendances

```
foundation ─┬─ security ─┐
            ├─ ai-provider ─┴─ ai-conversation ─┬─ discord ─┐
            └─ job-scheduler ────────────────────┼───────────┴─ notifications ─ reminders ─ commitments ─┐
                                                 ├─ memory ─ knowledge ─ learning ─ challenges           │
                                                 ├─ projects ─ goals-tasks ──────────────────────────────┼─ scheduling
                                                 ├─ habits                                                │
                                                 └─ research ─┬─ watch ─┐                                 │
                                                              └─ decisions                                │
         notifications + goals-tasks + habits + commitments + scheduling + watch ─→ proactive-monitoring
         proactive-monitoring ─→ daily-routines ─→ reviews ─→ dashboard ;  proactive-monitoring ─→ autonomy
```

## 7. Vérification de chaque branche

Script unique `pnpm verify` = `lint` → `typecheck` (`tsc --noEmit`) → `test` (tous) → `build`.

1. `pnpm test <module>` (ciblé) puis `pnpm verify` complet.
2. `git diff develop...HEAD` relu en entier : périmètre respecté, pas de secret, pas de TODO à la place d'une fonctionnalité.
3. Migrations : appliquées sur une base vierge **et** sur une copie de la base de la branche précédente (PGlite ; `pnpm test:pg` pour PostgreSQL).
4. Échec → cause identifiée, commit `fix(...)` atomique sur la branche, `pnpm verify` relancé en entier.
5. Rapport `docs/validation/<branche>.md` : commits, résultats des commandes, couverture des cas, limites connues.
6. `git merge --no-ff` vers `develop`, puis `pnpm verify` sur `develop` avant d'ouvrir la branche suivante.

Interdits : `it.skip`, `eslint-disable` de complaisance, `@ts-ignore`, `any` non justifié.

Tests clés par nature :
- Services : PGlite migré (un clone par test), `FakeClock` ; `pnpm test:pg` contre un vrai PostgreSQL.
- IA : `FakeLLM` scripté (séquences d'appels d'outils), aucun réseau.
- Planificateur : avancement du `FakeClock`, redémarrage simulé (nouveau runner sur la même base), double déclenchement → un seul envoi.
- Discord : adaptateur fin testé avec un faux client ; refus non-propriétaire.

## 8. Risques identifiés

- **Fuseau** : système ≠ Antananarivo sur cette machine → tout via `luxon` + fuseau configuré.
- **Coûts IA** : cycles horaires déterministes ; IA seulement sur détection qualifiée ; plafond journalier configurable.
- **Mémoire auto** : risque de bruit → seuil d'importance + dédoublonnage par similarité avant écriture.
- **Prompt injection** via recherche/veille → contenu isolé, outils sensibles soumis à confirmation.
- **Embeddings** : le fournisseur LLM choisi peut ne pas en fournir → abstraction séparée.
- **Disponibilité** : un processus en régime normal ; un chevauchement pendant un redéploiement est toléré (baux, inbox). Un arrêt long est couvert par le rattrapage, pas par de la haute disponibilité.
- **Base « serverless »** : le planificateur interroge la base toutes les 30 s au plus ; une offre facturée au temps actif ne se mettrait jamais en veille (ADR 0005).
- **OAuth Google en mode Testing** : jetons de rafraîchissement valables 7 jours (ADR 0004).
