import { ConversationStore } from '../ai/conversation.js';
import { Orchestrator } from '../ai/orchestrator.js';
import { PersonalitySource } from '../ai/personality.js';
import type { Embedder, LLM } from '../ai/provider/types.js';
import { ToolRegistry } from '../ai/tools.js';
import { AiUsage, TrackedEmbedder, TrackedLLM } from '../ai/usage.js';
import type { Clock } from '../core/clock.js';
import type { Config } from '../core/config.js';
import type { Logger } from '../core/logger.js';
import { SettingsService } from '../core/settings.js';
import { TimeZone } from '../core/time.js';
import type { Db } from '../db/client.js';
import { AuditService } from '../security/audit.js';
import { ConfirmationService } from '../security/confirmations.js';
import { ActionGate } from '../security/gate.js';
import { PermissionService } from '../security/permissions.js';
import { Scheduler } from '../runtime/jobs/scheduler.js';
import { NotificationService } from '../runtime/notifications/service.js';
import { Inbox } from '../runtime/inbox/service.js';
import { ReminderService } from '../modules/reminders/service.js';
import { reminderTools } from '../modules/reminders/tools.js';
import { MemoryService } from '../modules/memory/service.js';
import { memoryTools } from '../modules/memory/tools.js';
import { KnowledgeService } from '../modules/knowledge/service.js';
import { knowledgeTools } from '../modules/knowledge/tools.js';
import { ProjectService } from '../modules/projects/service.js';
import { projectTools } from '../modules/projects/tools.js';
import { GoalService } from '../modules/goals/service.js';
import { goalTools } from '../modules/goals/tools.js';
import { TaskService } from '../modules/tasks/service.js';
import { taskTools } from '../modules/tasks/tools.js';
import { HabitService } from '../modules/habits/service.js';
import { habitTools } from '../modules/habits/tools.js';
import { CommitmentService } from '../modules/commitments/service.js';
import { commitmentTools } from '../modules/commitments/tools.js';
import { PlanningService } from '../modules/planning/service.js';
import { planningTools } from '../modules/planning/tools.js';
import { LearningService } from '../modules/learning/service.js';
import { learningTools } from '../modules/learning/tools.js';
import { ChallengeService } from '../modules/challenges/service.js';
import { challengeTools } from '../modules/challenges/tools.js';
import { ResearchService } from '../modules/research/service.js';
import { researchTools } from '../modules/research/tools.js';
import type { SearchProvider } from '../research/types.js';
import { WatchService } from '../modules/watch/service.js';
import { watchTools } from '../modules/watch/tools.js';
import { DecisionService } from '../modules/decisions/service.js';
import { decisionTools } from '../modules/decisions/tools.js';
import { MonitoringService } from '../runtime/monitoring/service.js';
import { RoutineService } from '../runtime/routines/service.js';
import { DashboardService } from '../runtime/dashboard.js';
import { ReviewService } from '../modules/reviews/service.js';
import { GoogleCalendar } from '../integrations/google/calendar.js';
import { GoogleTasks } from '../integrations/google/tasks.js';
import { NotionApi } from '../integrations/notion/api.js';
import { NotionService } from '../modules/notion/service.js';
import { notionTools } from '../modules/notion/tools.js';
import type { NotionPort } from '../modules/notion/port.js';
import { GOOGLE_CALENDAR_SCOPE, GOOGLE_TASKS_SCOPE, GoogleAuth } from '../integrations/google/oauth.js';
import { CalendarService } from '../modules/calendar/service.js';
import { calendarTools } from '../modules/calendar/tools.js';
import type { CalendarPort } from '../modules/calendar/port.js';
import { TaskSyncService } from '../modules/tasksync/service.js';
import type { TaskListPort } from '../modules/tasksync/port.js';
import { HttpClient, type FetchFn } from '../integrations/http.js';
import { SecretBox } from '../security/secrets.js';
import { AutonomyService } from '../security/autonomy.js';
import { autonomyTools } from '../security/tools.js';

export interface ContainerDeps {
  config: Config;
  db: Db;
  clock: Clock;
  logger: Logger;
  llm: LLM;
  embedder?: Embedder;
  search?: SearchProvider;
  /** HTTP transport of the integrations (tests inject a fake). */
  fetch?: FetchFn;
  /** Replaces Google Calendar (tests). */
  calendarPort?: CalendarPort;
  /** Replaces Google Tasks (tests). */
  taskListPort?: TaskListPort;
  /** Replaces the Notion API (tests). */
  notionPort?: NotionPort;
}

/** Composition root: builds every service once. Interfaces only call these services. */
export async function createServices({ config, db, clock, logger, llm, embedder, search, fetch: fetchFn, calendarPort, taskListPort, notionPort }: ContainerDeps) {
  const tz = new TimeZone(config.TIMEZONE);
  const settings = new SettingsService(db, clock);
  const usage = new AiUsage(db, clock, tz, config.AI_DAILY_TOKEN_BUDGET);
  const trackedLlm = new TrackedLLM(llm, usage);
  const trackedEmbedder = embedder ? new TrackedEmbedder(embedder, usage) : undefined;
  const permissions = new PermissionService(db, clock);
  const audit = new AuditService(db, clock);
  const confirmations = new ConfirmationService(db, clock);
  const gate = new ActionGate(permissions, confirmations, audit);
  const autonomy = new AutonomyService(settings, clock, audit);
  const tools = new ToolRegistry(permissions, gate, confirmations, audit, logger);
  const conversations = new ConversationStore(db, clock);
  tools.register(...autonomyTools(autonomy, clock));
  const inbox = new Inbox(db, clock);
  const secrets = config.ENCRYPTION_KEY ? new SecretBox(config.ENCRYPTION_KEY, config.ENCRYPTION_KEY_PREVIOUS) : undefined;
  const googleConfig =
    config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET
      ? { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET, redirectUri: config.GOOGLE_REDIRECT_URI }
      : undefined;
  const google = new GoogleAuth(db, clock, new HttpClient('Google', { fetch: fetchFn }), audit, googleConfig, secrets);
  const scheduler = new Scheduler(db, clock, tz, logger);
  const notifications = new NotificationService(db, clock, settings, logger);
  scheduler.register('notifications.flush', async () => void (await notifications.flush()));
  await scheduler.ensureRecurring({ type: 'notifications.flush', dedupeKey: 'notifications.flush', recurrence: { kind: 'interval', minutes: 1 } });
  const reminders = new ReminderService(db, clock, tz, scheduler, notifications);
  tools.register(...reminderTools(reminders, tz));
  const personality = new PersonalitySource(config.PERSONALITY_PATH, logger, config.PERSONALITY_TEXT);
  const orchestrator = new Orchestrator({
    llm: trackedLlm,
    tools,
    store: conversations,
    personality,
    clock,
    tz,
    logger,
  });

  const ownerProfile = config.OWNER_PROFILE && `## Profil du propriétaire (fourni par lui)\n${config.OWNER_PROFILE}`;
  if (ownerProfile) orchestrator.addContextProvider(async () => ownerProfile);

  const memory = new MemoryService(db, clock, settings, trackedLlm, trackedEmbedder, logger);
  tools.register(...memoryTools(memory));
  orchestrator.addContextProvider((text) => memory.contextFor(text));
  orchestrator.addTurnListener((text, conversationId) => memory.extractFrom(text, conversationId));
  scheduler.register('memory.reindex', async () => void (await memory.reindex()));
  await scheduler.ensureRecurring({ type: 'memory.reindex', dedupeKey: 'memory.reindex', recurrence: { kind: 'daily', hour: 3, minute: 0 } });
  const notion = new NotionService(notionPort ?? (config.NOTION_TOKEN ? new NotionApi(new HttpClient('Notion', { fetch: fetchFn }), config.NOTION_TOKEN) : undefined));
  tools.register(...notionTools(notion));
  const knowledge = new KnowledgeService(db, clock, trackedEmbedder, logger);
  tools.register(...knowledgeTools(knowledge));
  scheduler.register('knowledge.reindex', async () => void (await knowledge.reindex()));
  await scheduler.ensureRecurring({ type: 'knowledge.reindex', dedupeKey: 'knowledge.reindex', recurrence: { kind: 'daily', hour: 3, minute: 10 } });
  const projects = new ProjectService(db, clock);
  tools.register(...projectTools(projects, tz, clock));
  const goals = new GoalService(db, clock, projects);
  const tasks = new TaskService(db, clock, projects, goals);
  tools.register(...goalTools(goals, tasks, tz, clock), ...taskTools(tasks, tz, clock));
  const taskSync = new TaskSyncService(db, clock, tz, settings, tasks, taskListPort ?? new GoogleTasks(google), taskListPort ? async () => true : () => google.has(GOOGLE_TASKS_SCOPE), logger);
  scheduler.register('tasks.sync', async () => void (await taskSync.sync()));
  await scheduler.ensureRecurring({ type: 'tasks.sync', dedupeKey: 'tasks.sync', recurrence: { kind: 'interval', minutes: 10 } });
  const habits = new HabitService(db, clock, tz);
  tools.register(...habitTools(habits));
  const commitments = new CommitmentService(db, clock, tz, reminders);
  tools.register(...commitmentTools(commitments, tz, clock));
  const calendar = new CalendarService(calendarPort ?? new GoogleCalendar(google, tz), calendarPort ? async () => true : () => google.has(GOOGLE_CALENDAR_SCOPE), clock, tz);
  tools.register(...calendarTools(calendar, tz, clock));
  const planning = new PlanningService(db, clock, tz, tasks, commitments, reminders, calendar);
  tools.register(...planningTools(planning, tz, clock));
  const learning = new LearningService(db, clock, trackedLlm);
  tools.register(...learningTools(learning));
  const challenges = new ChallengeService(db, clock, trackedLlm, learning);
  tools.register(...challengeTools(challenges));
  const research = new ResearchService(db, clock, trackedLlm, search);
  tools.register(...researchTools(research));
  const watch = new WatchService(db, clock, scheduler, research, notifications, logger);
  tools.register(...watchTools(watch));
  const decisions = new DecisionService(db, clock, tz, trackedLlm, memory, research, reminders);
  tools.register(...decisionTools(decisions, tz, clock));
  const monitoring = new MonitoringService({
    db,
    clock,
    tz,
    logger,
    llm: trackedLlm,
    scheduler,
    notifications,
    gate,
    planning,
    detectorDeps: { clock, tz, tasks, commitments, habits, projects, goals, learning, planning },
    autonomy,
  });
  await monitoring.install();
  const routines = new RoutineService({ clock, tz, logger, settings, scheduler, notifications, llm: trackedLlm, personality, ownerProfile, tasks, habits, commitments, learning, calendar, autonomy });
  await routines.install();
  const reviews = new ReviewService(db, clock, tz, trackedLlm, logger, { tasks, habits, goals, projects }, notifications, scheduler, autonomy);
  await reviews.install(scheduler);
  const dashboard = new DashboardService({ db, clock, tz, tasks, habits, reminders, calendar, goals, projects, usage, autonomy, notifications, google, notion });

  return {
    config,
    db,
    clock,
    tz,
    logger,
    settings,
    usage,
    llm: trackedLlm,
    embedder: trackedEmbedder,
    permissions,
    audit,
    confirmations,
    gate,
    autonomy,
    tools,
    conversations,
    inbox,
    google,
    calendar,
    taskSync,
    notion,
    personality,
    orchestrator,
    scheduler,
    notifications,
    reminders,
    memory,
    knowledge,
    projects,
    goals,
    tasks,
    habits,
    commitments,
    planning,
    learning,
    challenges,
    research,
    watch,
    decisions,
    monitoring,
    routines,
    reviews,
    dashboard,
  };
}

export type Services = Awaited<ReturnType<typeof createServices>>;
