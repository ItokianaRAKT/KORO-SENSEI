import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { rankBySimilarity, textScore, tryEmbed } from '../../ai/semantic.js';
import type { Embedder, LLM } from '../../ai/provider/types.js';
import { toBlob } from '../../ai/provider/vectors.js';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix, shortId } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { SettingsService } from '../../core/settings.js';
import type { Db } from '../../db/client.js';
import { memories, memoryKinds, type MemoryKind } from './schema.js';

export type Memory = typeof memories.$inferSelect;
type Scored = Memory & { score: number };

/** Above this similarity a new fact is the same fact. */
const DUPLICATE_SIMILARITY = 0.92;
/** Memories at least this relevant are added to the conversation context. */
const CONTEXT_SIMILARITY = 0.55;
/** Auto-extracted facts below this importance are dropped (noise filter). */
const MIN_AUTO_IMPORTANCE = 3;
const AUTO_KEY = 'memory.auto_extract';

const extractionSchema = z.object({
  facts: z
    .array(
      z.object({
        kind: z.enum(memoryKinds),
        content: z.string().min(3),
        importance: z.number().int().min(1).max(5),
        replaces: z.string().nullish(),
      }),
    )
    .max(5),
});

const EXTRACTION_PROMPT = `Tu extrais des faits durables sur le propriétaire à partir de son dernier message.
Garde uniquement : profil, préférences, ambitions, événements marquants, compétences, difficultés, informations de projets.
Ignore les demandes ponctuelles, les questions, les politesses et tout ce qui ne le décrit pas.
Rédige chaque fait comme une phrase autonome à la troisième personne (« Il préfère… »).
importance : 1 (anecdotique) à 5 (essentiel et durable).
Si un fait met à jour ou contredit un souvenir existant listé, mets son id dans "replaces".
Réponds uniquement en JSON : {"facts":[{"kind":"...","content":"...","importance":3,"replaces":null}]} ; {"facts":[]} si rien.`;

export class MemoryService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly settings: SettingsService,
    private readonly llm: LLM,
    private readonly embedder: Embedder | undefined,
    private readonly logger: Logger,
  ) {}

  async active(): Promise<Memory[]> {
    return this.db.select().from(memories).where(and(isNull(memories.deletedAt), isNull(memories.supersededBy)));
  }

  async list(kind?: MemoryKind): Promise<Memory[]> {
    return (await this.active())
      .filter((m) => !kind || m.kind === kind)
      .sort((a, b) => b.importance - a.importance || b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Stores a fact unless an equivalent one exists (returns the existing one, importance raised if needed).
   * `replaces` supersedes an older memory: it is kept for history but no longer used.
   */
  async remember(input: {
    kind: MemoryKind;
    content: string;
    importance: number;
    source: Memory['source'];
    sourceRef?: string;
    replaces?: string;
  }): Promise<{ memory: Memory; duplicate: boolean }> {
    const content = input.content.trim();
    if (!content) throw new UserError('Souvenir vide.');
    const vector = await tryEmbed(this.embedder, content, 'document', this.logger);
    const dup = await this.findDuplicate(content, vector);
    if (dup && dup.id !== input.replaces) {
      if (input.importance > dup.importance) await this.update(dup.id, { importance: input.importance });
      return { memory: { ...dup, importance: Math.max(dup.importance, input.importance) }, duplicate: true };
    }
    const now = this.clock.now().toISOString();
    const row: Memory = {
      id: newId(),
      kind: input.kind,
      content,
      importance: Math.min(5, Math.max(1, Math.round(input.importance))),
      source: input.source,
      sourceRef: input.sourceRef ?? null,
      supersededBy: null,
      deletedAt: null,
      embedding: vector ? toBlob(vector) : null,
      embeddingModel: vector ? (this.embedder?.model ?? null) : null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.transaction(async () => {
      await this.db.insert(memories).values(row);
      if (input.replaces) {
        const old = pickByPrefix(await this.active(), input.replaces, 'Souvenir');
        await this.update(old.id, { supersededBy: row.id });
      }
    });
    return { memory: row, duplicate: false };
  }

  async forget(idPrefix: string): Promise<Memory> {
    const m = pickByPrefix(await this.active(), idPrefix, 'Souvenir');
    await this.update(m.id, { deletedAt: this.clock.now().toISOString() });
    return m;
  }

  async search(query: string, limit = 8): Promise<Scored[]> {
    const rows = await this.active();
    const vector = await tryEmbed(this.embedder, query, 'query', this.logger);
    if (vector && this.embedder) {
      const ranked = rankBySimilarity(vector, this.embedder.model, rows);
      if (ranked.length > 0) return ranked.slice(0, limit);
    }
    return rows
      .map((m) => ({ ...m, score: textScore(query, m.content) }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /** Conversation context: essential facts plus memories relevant to the message. */
  async contextFor(userText: string): Promise<string | undefined> {
    const essentials = (await this.active()).filter((m) => m.importance >= 5);
    const relevant = (await this.search(userText, 6)).filter((m) => m.score >= CONTEXT_SIMILARITY);
    const seen = new Set<string>();
    const lines = [...essentials, ...relevant]
      .filter((m) => !seen.has(m.id) && seen.add(m.id))
      .map((m) => `- [${shortId(m.id)}] (${m.kind}) ${m.content}`);
    return lines.length ? `## Ce que tu sais du propriétaire\n${lines.join('\n')}` : undefined;
  }

  async isAutoExtractEnabled(): Promise<boolean> {
    return this.settings.get(AUTO_KEY, true);
  }

  async setAutoExtract(enabled: boolean): Promise<void> {
    await this.settings.set(AUTO_KEY, enabled);
  }

  /** After a conversation turn: extract durable facts from the owner's message (filtered). */
  async extractFrom(userText: string, conversationId?: string): Promise<Memory[]> {
    if (!(await this.isAutoExtractEnabled()) || userText.trim().length < 20) return [];
    const related = await this.search(userText, 5);
    const listing = related.map((m) => `- id ${shortId(m.id)} : ${m.content}`).join('\n') || '(aucun)';
    const res = await this.llm.complete({
      purpose: 'extraction',
      json: true,
      system: EXTRACTION_PROMPT,
      messages: [{ role: 'user', content: `Souvenirs existants proches :\n${listing}\n\nMessage du propriétaire :\n${userText}` }],
      maxOutputTokens: 600,
    });
    let parsed: z.infer<typeof extractionSchema>;
    try {
      parsed = extractionSchema.parse(JSON.parse(res.text));
    } catch (err) {
      this.logger.warn({ err, text: res.text.slice(0, 200) }, 'Unusable memory extraction output');
      return [];
    }
    const stored: Memory[] = [];
    for (const f of parsed.facts.filter((f) => f.importance >= MIN_AUTO_IMPORTANCE)) {
      const replaces = f.replaces && related.some((m) => m.id.startsWith(f.replaces as string)) ? f.replaces : undefined;
      const { memory, duplicate } = await this.remember({
        ...f,
        replaces,
        source: 'conversation',
        sourceRef: conversationId,
      });
      if (!duplicate) stored.push(memory);
    }
    if (stored.length) this.logger.info({ count: stored.length }, 'Memories extracted');
    return stored;
  }

  /** Embeds memories missing a vector for the current model (after an outage or a model change). */
  async reindex(): Promise<number> {
    if (!this.embedder) return 0;
    const missing = (await this.active()).filter((m) => m.embeddingModel !== this.embedder?.model);
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const vectors = await this.embedder.embed(batch.map((m) => m.content), 'document');
      for (const [n, m] of batch.entries())
        await this.update(m.id, { embedding: toBlob(vectors[n] as Float32Array), embeddingModel: this.embedder?.model ?? null });
    }
    return missing.length;
  }

  private async findDuplicate(content: string, vector: Float32Array | undefined): Promise<Memory | undefined> {
    const rows = await this.active();
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[.!]+$/, '').trim();
    const exact = rows.find((m) => norm(m.content) === norm(content));
    if (exact || !vector || !this.embedder) return exact;
    const best = rankBySimilarity(vector, this.embedder.model, rows)[0];
    return best && best.score >= DUPLICATE_SIMILARITY ? best : undefined;
  }

  private async update(id: string, set: Partial<Memory>): Promise<void> {
    await this.db
      .update(memories)
      .set({ ...set, updatedAt: this.clock.now().toISOString() })
      .where(eq(memories.id, id));
  }
}
