import { desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { askJson } from '../../ai/json.js';
import type { LLM } from '../../ai/provider/types.js';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { Db } from '../../db/client.js';
import type { LearningService } from '../learning/service.js';
import { challenges, type ChallengeStatus } from './schema.js';

export type Challenge = typeof challenges.$inferSelect;
const PASS_SCORE = 50;

const generatedSchema = z.object({
  title: z.string().min(3),
  description: z.string().min(10),
  difficulty: z.number().int().min(1).max(5),
  estimateMin: z.number().int().min(5).max(600),
});
const evaluationSchema = z.object({ score: z.number().min(0).max(100), feedback: z.string() });

export class ChallengeService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly llm: LLM,
    private readonly learning: LearningService,
  ) {}

  /** AI-generated challenge, tailored to a learning path (current step and gaps) when given. */
  async generate(input: { category: string; difficulty?: number; pathId?: string }): Promise<Challenge> {
    const category = input.category.trim() || 'général';
    let context = '';
    let pathId: string | null = null;
    if (input.pathId) {
      const { path, step } = await this.learning.current(input.pathId);
      pathId = path.id;
      const gaps = (await this.learning.openGaps(path.id)).map((g) => g.topic);
      context = `Parcours : ${path.subject} (objectif : ${path.goal}). Étape en cours : ${step?.title ?? 'terminé'}. Lacunes : ${gaps.join(', ') || 'aucune'}.`;
    }
    const recent = (await this.list(['done', 'failed'])).slice(0, 5).map((c) => `${c.title} (${c.score ?? '?'}/100)`);
    const g = await askJson(this.llm, {
      purpose: 'analysis',
      system:
        'Tu proposes UN défi concret, réalisable et vérifiable, qui fait progresser. JSON : {"title":"…","description":"consignes précises et critère de réussite","difficulty":1-5,"estimateMin":minutes}',
      user: `Catégorie : ${category}\n${input.difficulty ? `Difficulté souhaitée : ${input.difficulty}/5\n` : ''}${context}\nDéfis récents : ${recent.join(' ; ') || 'aucun'}`,
      schema: generatedSchema,
      maxOutputTokens: 800,
    });
    return this.insert({ ...g, category, pathId });
  }

  async create(input: { category: string; title: string; description: string; difficulty: number; estimateMin?: number }): Promise<Challenge> {
    if (!input.title.trim()) throw new UserError('Titre requis.');
    return this.insert({ ...input, estimateMin: input.estimateMin ?? null, pathId: null });
  }

  async find(idPrefix: string): Promise<Challenge> {
    return pickByPrefix(await this.db.select().from(challenges), idPrefix, 'Défi');
  }

  async list(statuses: ChallengeStatus[] = ['proposed', 'accepted']): Promise<Challenge[]> {
    return this.db.select().from(challenges).where(inArray(challenges.status, statuses)).orderBy(desc(challenges.createdAt));
  }

  async accept(idPrefix: string, dueAt?: Date): Promise<Challenge> {
    const c = await this.find(idPrefix);
    if (c.status !== 'proposed') throw new UserError('Seul un défi proposé peut être accepté.');
    return this.update(c.id, { status: 'accepted', dueAt: dueAt?.toISOString() ?? null });
  }

  async skip(idPrefix: string): Promise<Challenge> {
    const c = await this.find(idPrefix);
    if (c.status !== 'proposed' && c.status !== 'accepted') throw new UserError('Ce défi est déjà clos.');
    return this.update(c.id, { status: 'skipped' });
  }

  /** The AI evaluates the owner's report against the challenge's success criterion. */
  async submit(idPrefix: string, result: string): Promise<Challenge> {
    const c = await this.find(idPrefix);
    if (c.status !== 'accepted' && c.status !== 'proposed') throw new UserError('Ce défi est déjà clos.');
    if (!result.trim()) throw new UserError('Décris ce que tu as fait.');
    const ev = await askJson(this.llm, {
      purpose: 'analysis',
      system: 'Tu évalues honnêtement la réalisation d’un défi selon son critère de réussite. JSON : {"score":0-100,"feedback":"points forts, manques, piste suivante"}',
      user: `Défi : ${c.title}\nConsignes : ${c.description}\nCompte rendu : ${result}`,
      schema: evaluationSchema,
      maxOutputTokens: 600,
    });
    const score = Math.round(ev.score);
    return this.update(c.id, {
      status: score >= PASS_SCORE ? 'done' : 'failed',
      result,
      score,
      feedback: ev.feedback,
      completedAt: this.clock.now().toISOString(),
    });
  }

  async stats() {
    const closed = await this.db.select().from(challenges).where(inArray(challenges.status, ['done', 'failed'])).orderBy(desc(challenges.completedAt));
    const byCategory = new Map<string, { done: number; failed: number; scores: number[] }>();
    for (const c of closed) {
      const s = byCategory.get(c.category) ?? { done: 0, failed: 0, scores: [] };
      s[c.status === 'done' ? 'done' : 'failed']++;
      if (c.score !== null) s.scores.push(c.score);
      byCategory.set(c.category, s);
    }
    const streak = closed.findIndex((c) => c.status !== 'done');
    const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
    return {
      total: closed.length,
      done: closed.filter((c) => c.status === 'done').length,
      successRate: closed.length ? Math.round((100 * closed.filter((c) => c.status === 'done').length) / closed.length) : 0,
      averageScore: avg(closed.flatMap((c) => (c.score === null ? [] : [c.score]))),
      streak: streak === -1 ? closed.length : streak,
      categories: [...byCategory].map(([category, s]) => ({ category, done: s.done, failed: s.failed, averageScore: avg(s.scores) })),
    };
  }

  private async insert(input: { category: string; title: string; description: string; difficulty: number; estimateMin: number | null; pathId: string | null }): Promise<Challenge> {
    const now = this.clock.now().toISOString();
    const row: Challenge = {
      id: newId(),
      ...input,
      difficulty: Math.min(5, Math.max(1, input.difficulty)),
      dueAt: null,
      status: 'proposed',
      result: null,
      score: null,
      feedback: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.insert(challenges).values(row);
    return row;
  }

  private async update(id: string, set: Partial<Challenge>): Promise<Challenge> {
    await this.db.update(challenges).set({ ...set, updatedAt: this.clock.now().toISOString() }).where(eq(challenges.id, id));
    return this.find(id);
  }
}
