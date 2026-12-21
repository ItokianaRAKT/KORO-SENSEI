import { and, asc, eq, inArray, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import { askJson } from '../../ai/json.js';
import type { LLM } from '../../ai/provider/types.js';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import { type Db, first } from '../../db/client.js';
import { assessments, learningModules, learningPaths, learningSteps, skillGaps, type Level } from './schema.js';

export type LearningPath = typeof learningPaths.$inferSelect;
export type LearningStep = typeof learningSteps.$inferSelect;
export type Assessment = typeof assessments.$inferSelect;
export type SkillGap = typeof skillGaps.$inferSelect;

const DAY = 86_400_000;
/** Spaced repetition: each successful review doubles the interval; past this the gap is resolved. */
const RESOLVED_AFTER_DAYS = 30;
const PASS_SCORE = 70;

const pathSchema = z.object({
  modules: z
    .array(
      z.object({
        title: z.string().min(2),
        steps: z.array(z.object({ title: z.string().min(2), content: z.string().min(10) })).min(1).max(6),
      }),
    )
    .min(2)
    .max(8),
});
const questionSchema = z.object({ question: z.string().min(5) });
const evaluationSchema = z.object({
  score: z.number().min(0).max(100),
  feedback: z.string(),
  gaps: z.array(z.object({ topic: z.string().min(2), severity: z.number().int().min(1).max(3) })).max(3),
});

export class LearningService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly llm: LLM,
  ) {}

  /** Asks the AI for a structured path (modules → steps) and stores it. */
  async createPath(input: { subject: string; goal: string; level: Level }): Promise<LearningPath> {
    if (!input.subject.trim()) throw new UserError('Sujet requis.');
    const plan = await askJson(this.llm, {
      purpose: 'analysis',
      system:
        'Tu conçois des parcours d’apprentissage progressifs en français. Réponds en JSON : ' +
        '{"modules":[{"title":"…","steps":[{"title":"…","content":"explication concise et exercice pratique"}]}]}. ' +
        '3 à 6 modules, 2 à 5 étapes chacun, du plus simple au plus avancé, adaptés au niveau et à l’objectif.',
      user: `Sujet : ${input.subject}\nObjectif : ${input.goal}\nNiveau actuel : ${input.level}`,
      schema: pathSchema,
      maxOutputTokens: 4000,
    });
    const now = this.now();
    const path: LearningPath = { id: newId(), subject: input.subject.trim(), goal: input.goal.trim(), levelInitial: input.level, status: 'active', createdAt: now, updatedAt: now };
    await this.db.transaction(async () => {
      await this.db.insert(learningPaths).values(path);
      for (const [i, m] of plan.modules.entries()) {
        const moduleId = newId();
        await this.db.insert(learningModules).values({ id: moduleId, pathId: path.id, position: i + 1, title: m.title, status: 'todo', createdAt: now, updatedAt: now });
        await this.db.insert(learningSteps).values(
          m.steps.map((s, j) => ({ id: newId(), moduleId, position: j + 1, title: s.title, content: s.content, status: 'todo' as const, createdAt: now, updatedAt: now })),
        );
      }
    });
    return path;
  }

  async find(idPrefix: string): Promise<LearningPath> {
    return pickByPrefix(await this.db.select().from(learningPaths), idPrefix, 'Parcours');
  }

  async list(): Promise<(LearningPath & { done: number; total: number })[]> {
    const paths = await this.db.select().from(learningPaths);
    return Promise.all(
      paths.map(async (p) => {
        const steps = await this.steps(p.id);
        return { ...p, done: steps.filter((s) => s.status === 'done').length, total: steps.length };
      }),
    );
  }

  /** Steps in order, with their module. */
  async steps(pathId: string): Promise<(LearningStep & { moduleTitle: string; modulePosition: number })[]> {
    const rows = await this.db
      .select({ step: learningSteps, moduleTitle: learningModules.title, modulePosition: learningModules.position })
      .from(learningSteps)
      .innerJoin(learningModules, eq(learningModules.id, learningSteps.moduleId))
      .where(eq(learningModules.pathId, pathId))
      .orderBy(asc(learningModules.position), asc(learningSteps.position));
    return rows.map((r) => ({ ...r.step, moduleTitle: r.moduleTitle, modulePosition: r.modulePosition }));
  }

  async current(idPrefix: string) {
    const p = await this.find(idPrefix);
    return { path: p, step: (await this.steps(p.id)).find((s) => s.status !== 'done') };
  }

  /** Completes the current step; closes modules and the path when finished. */
  async completeCurrent(idPrefix: string): Promise<{ step: LearningStep; pathDone: boolean }> {
    const { path, step } = await this.current(idPrefix);
    if (!step) throw new UserError('Parcours déjà terminé.');
    const now = this.now();
    let pathDone = false;
    await this.db.transaction(async () => {
      await this.db.update(learningSteps).set({ status: 'done', doneAt: now, updatedAt: now }).where(eq(learningSteps.id, step.id));
      const all = await this.steps(path.id);
      const moduleOpen = all.some((s) => s.moduleId === step.moduleId && s.status !== 'done');
      await this.db.update(learningModules).set({ status: moduleOpen ? 'doing' : 'done', updatedAt: now }).where(eq(learningModules.id, step.moduleId));
      pathDone = all.every((s) => s.status === 'done');
      if (pathDone) await this.db.update(learningPaths).set({ status: 'done', updatedAt: now }).where(eq(learningPaths.id, path.id));
    });
    return { step, pathDone };
  }

  /** Generates a question on the current step, or on a skill gap under review. */
  async quiz(idPrefix: string, gapId?: string): Promise<Assessment> {
    const path = await this.find(idPrefix);
    const gap = gapId ? pickByPrefix(await this.openGaps(path.id), gapId, 'Lacune') : undefined;
    const step = gap ? undefined : ((await this.current(path.id)).step ?? (await this.steps(path.id)).at(-1));
    if (!gap && !step) throw new UserError('Ce parcours n’a pas d’étape.');
    const topic = gap ? `Révision de la lacune : ${gap.topic}` : `Étape « ${step?.title} » : ${step?.content}`;
    const { question } = await askJson(this.llm, {
      purpose: 'analysis',
      system: 'Tu es un examinateur bienveillant. Pose UNE question ouverte, précise, qui vérifie la compréhension réelle (pas de QCM). JSON : {"question":"…"}',
      user: `Sujet : ${path.subject}\n${topic}`,
      schema: questionSchema,
      maxOutputTokens: 400,
    });
    const now = this.now();
    const row: Assessment = {
      id: newId(),
      pathId: path.id,
      stepId: step?.id ?? null,
      gapId: gap?.id ?? null,
      question,
      answer: null,
      score: null,
      feedback: null,
      answeredAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.insert(assessments).values(row);
    return row;
  }

  /** Evaluates an answer, records gaps and updates spaced-repetition schedules. */
  async answer(assessmentPrefix: string, answer: string): Promise<Assessment & { newGaps: string[] }> {
    const a = pickByPrefix(await this.db.select().from(assessments).where(isNull(assessments.answeredAt)), assessmentPrefix, 'Question');
    if (!answer.trim()) throw new UserError('Réponse vide.');
    const path = await this.find(a.pathId);
    const ev = await askJson(this.llm, {
      purpose: 'analysis',
      system:
        'Tu évalues la réponse d’un apprenant. Sois exigeant mais juste. JSON : {"score":0-100,"feedback":"correction et explication courte","gaps":[{"topic":"notion mal maîtrisée","severity":1-3}]}. gaps vide si la réponse est bonne.',
      user: `Sujet : ${path.subject}\nQuestion : ${a.question}\nRéponse : ${answer}`,
      schema: evaluationSchema,
      maxOutputTokens: 800,
    });
    const now = this.clock.now();
    const newGaps: string[] = [];
    await this.db.transaction(async () => {
      await this.db
        .update(assessments)
        .set({ answer, score: Math.round(ev.score), feedback: ev.feedback, answeredAt: now.toISOString(), updatedAt: now.toISOString() })
        .where(eq(assessments.id, a.id));
      if (a.gapId) await this.reviewGap(a.gapId, ev.score >= PASS_SCORE);
      if (ev.score < PASS_SCORE)
        for (const g of ev.gaps) {
          if ((await this.openGaps(path.id)).some((x) => x.topic.toLowerCase() === g.topic.toLowerCase())) continue;
          await this.db
            .insert(skillGaps)
            .values({
              id: newId(),
              pathId: path.id,
              topic: g.topic,
              severity: g.severity,
              intervalDays: 1,
              nextReviewAt: new Date(now.getTime() + DAY).toISOString(),
              resolvedAt: null,
              createdAt: now.toISOString(),
              updatedAt: now.toISOString(),
            });
          newGaps.push(g.topic);
        }
    });
    return { ...a, answer, score: Math.round(ev.score), feedback: ev.feedback, answeredAt: now.toISOString(), newGaps };
  }

  async openGaps(pathId?: string): Promise<SkillGap[]> {
    return this.db
      .select()
      .from(skillGaps)
      .where(pathId ? and(isNull(skillGaps.resolvedAt), eq(skillGaps.pathId, pathId)) : isNull(skillGaps.resolvedAt));
  }

  /** Gaps whose review is due now (active paths only). */
  async dueReviews(): Promise<(SkillGap & { subject: string })[]> {
    const active = await this.db.select().from(learningPaths).where(eq(learningPaths.status, 'active'));
    if (active.length === 0) return [];
    const subjects = new Map(active.map((p) => [p.id, p.subject]));
    const gaps = await this.db
      .select()
      .from(skillGaps)
      .where(and(isNull(skillGaps.resolvedAt), lte(skillGaps.nextReviewAt, this.now()), inArray(skillGaps.pathId, [...subjects.keys()])));
    return gaps.map((g) => ({ ...g, subject: subjects.get(g.pathId) as string }));
  }

  async setStatus(idPrefix: string, status: LearningPath['status']): Promise<LearningPath> {
    const p = await this.find(idPrefix);
    await this.db.update(learningPaths).set({ status, updatedAt: this.now() }).where(eq(learningPaths.id, p.id));
    return { ...p, status };
  }

  private async reviewGap(gapId: string, success: boolean): Promise<void> {
    const g = await this.db.select().from(skillGaps).where(eq(skillGaps.id, gapId)).then(first);
    if (!g) return;
    const now = this.clock.now();
    const interval = success ? g.intervalDays * 2 + 1 : 1; // 1 → 3 → 7 → 15 → 31
    await this.db
      .update(skillGaps)
      .set({
        intervalDays: interval,
        nextReviewAt: new Date(now.getTime() + interval * DAY).toISOString(),
        resolvedAt: success && interval > RESOLVED_AFTER_DAYS ? now.toISOString() : null,
        updatedAt: now.toISOString(),
      })
      .where(eq(skillGaps.id, g.id));
  }

  private now(): string {
    return this.clock.now().toISOString();
  }
}
