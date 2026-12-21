import type { Clock } from '../../core/clock.js';
import type { TimeZone } from '../../core/time.js';
import type { CommitmentService } from '../../modules/commitments/service.js';
import type { GoalService } from '../../modules/goals/service.js';
import type { HabitService } from '../../modules/habits/service.js';
import type { LearningService } from '../../modules/learning/service.js';
import type { PlanningService } from '../../modules/planning/service.js';
import type { ProjectService } from '../../modules/projects/service.js';
import type { TaskService } from '../../modules/tasks/service.js';

export interface Finding {
  detector: string;
  subjectType: string;
  subjectId: string;
  /** Unique identity of this situation (includes the relevant date so a new due date is a new situation). */
  fingerprint: string;
  severity: 1 | 2 | 3;
  message: string;
  /** Do not report this subject again for this detector before this delay (ms). */
  cooldownMs?: number;
}

export interface DetectorDeps {
  clock: Clock;
  tz: TimeZone;
  tasks: TaskService;
  commitments: CommitmentService;
  habits: HabitService;
  projects: ProjectService;
  goals: GoalService;
  learning: LearningService;
  planning: PlanningService;
}

export type Detector = (d: DetectorDeps) => Promise<Finding[]>;

const H = 3_600_000;
const DAY = 24 * H;

export const detectors: Record<string, Detector> = {
  tasks_overdue: async ({ clock, tz, tasks }) =>
    (await tasks.list({ dueBefore: clock.now() })).map((t) => ({
      detector: 'tasks_overdue',
      subjectType: 'task',
      subjectId: t.id,
      fingerprint: `task_overdue:${t.id}:${t.dueAt}`,
      severity: t.priority === 'high' ? 3 : 2,
      message: `⚠️ Tâche en retard : ${t.title} (échéance ${tz.format(new Date(t.dueAt as string))})`,
    })),

  tasks_due_soon: async ({ clock, tz, tasks }) => {
    const now = clock.now();
    return (await tasks.list({ dueBefore: new Date(now.getTime() + 3 * H) }))
      .filter((t) => new Date(t.dueAt as string) > now)
      .map((t) => ({
        detector: 'tasks_due_soon',
        subjectType: 'task',
        subjectId: t.id,
        fingerprint: `task_due_soon:${t.id}:${t.dueAt}`,
        severity: 1,
        message: `⏳ Bientôt dû : ${t.title} (${tz.format(new Date(t.dueAt as string))})`,
      }));
  },

  commitments_late: async ({ tz, commitments }) =>
    (await commitments.late()).map((c) => ({
      detector: 'commitments_late',
      subjectType: 'commitment',
      subjectId: c.id,
      fingerprint: `commitment_late:${c.id}:${c.dueAt}`,
      severity: 3,
      message: `🤝 Engagement non tenu : ${c.description}${c.counterpart ? ` (envers ${c.counterpart})` : ''}, échéance ${tz.format(new Date(c.dueAt as string))}`,
    })),

  habits_evening: async ({ clock, tz, habits }) => {
    if (tz.localHour(clock.now()) < 20) return [];
    const date = tz.localDate(clock.now());
    return (await habits.pendingToday()).map((h) => ({
      detector: 'habits_evening',
      subjectType: 'habit',
      subjectId: h.id,
      fingerprint: `habit:${h.id}:${date}`,
      severity: 1,
      message: `🌱 Pas encore fait aujourd’hui : ${h.title}${h.streak ? ` (série de ${h.streak} en jeu)` : ''}`,
    }));
  },

  // One reminder per idle week: the fingerprint changes after 7, 14, 21… days without activity.
  projects_stale: async ({ clock, projects }) =>
    (await projects.list(['active'])).flatMap((p) => {
      const weeks = Math.floor((clock.now().getTime() - new Date(p.lastActivityAt).getTime()) / (7 * DAY));
      if (weeks < 1) return [];
      return [
        {
          detector: 'projects_stale',
          subjectType: 'project',
          subjectId: p.id,
          fingerprint: `project_stale:${p.id}:${p.lastActivityAt}:${weeks}`,
          severity: 1 as const,
          message: `📁 Projet sans activité depuis ${weeks * 7} jours ou plus : ${p.title}`,
        },
      ];
    }),

  goals_at_risk: async ({ clock, tz, goals, tasks }) => {
    const soon = (await goals.list()).filter(
      (g) => g.dueAt && new Date(g.dueAt).getTime() - clock.now().getTime() < 7 * DAY && new Date(g.dueAt) > clock.now(),
    );
    const progress = await Promise.all(soon.map((g) => tasks.goalProgress(g.id)));
    return soon
      .filter((_, i) => {
        const p = progress[i] as { done: number; total: number };
        return p.total === 0 || p.done / p.total < 0.5;
      })
      .map((g) => ({
        detector: 'goals_at_risk',
        subjectType: 'goal',
        subjectId: g.id,
        fingerprint: `goal_risk:${g.id}:${g.dueAt}`,
        severity: 2,
        message: `🎯 Objectif proche de l’échéance et peu avancé : ${g.title} (${tz.formatDate(new Date(g.dueAt as string))})`,
      }));
  },

  reviews_due: async ({ learning }) =>
    (await learning.dueReviews()).map((g) => ({
      detector: 'reviews_due',
      subjectType: 'skill_gap',
      subjectId: g.id,
      fingerprint: `review:${g.id}:${g.nextReviewAt}`,
      severity: 1,
      message: `🔁 Révision due (${g.subject}) : ${g.topic}`,
    })),

  overload_today: async ({ clock, tz, planning }) => {
    const date = tz.localDate(clock.now());
    if ((await planning.weeklyAvailability()).length === 0) return [];
    const overload = (await planning.build([date])).conflicts.find((c) => c.startsWith('Surcharge'));
    return overload
      ? [{ detector: 'overload_today', subjectType: 'day', subjectId: date, fingerprint: `overload:${date}`, severity: 2 as const, message: `📅 ${overload}` }]
      : [];
  },
};
