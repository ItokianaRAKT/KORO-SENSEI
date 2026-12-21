import { and, eq, inArray, isNull } from 'drizzle-orm';
import { rankBySimilarity, tryEmbed } from '../../ai/semantic.js';
import type { Embedder } from '../../ai/provider/types.js';
import { toBlob } from '../../ai/provider/vectors.js';
import type { Clock } from '../../core/clock.js';
import { UserError } from '../../core/errors.js';
import { newId, pickByPrefix } from '../../core/ids.js';
import type { Logger } from '../../core/logger.js';
import type { Db } from '../../db/client.js';
import { knowledgeItems, knowledgeTags, tags, type KnowledgeType } from './schema.js';

export type KnowledgeItem = typeof knowledgeItems.$inferSelect & { tags: string[] };

export interface KnowledgeInput {
  type: KnowledgeType;
  title: string;
  body?: string;
  url?: string;
  category?: string;
  tags?: string[];
  projectId?: string;
  learningPathId?: string;
}

const RRF_K = 60;
const normTag = (t: string) => t.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');

/** FTS5 query from free text: each word as a quoted prefix term, OR-combined (bm25 ranks). */
export function ftsQuery(text: string): string | undefined {
  const words = text.match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  return words.length ? words.map((w) => `"${w}"*`).join(' OR ') : undefined;
}

export class KnowledgeService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly embedder: Embedder | undefined,
    private readonly logger: Logger,
  ) {}

  async add(input: KnowledgeInput): Promise<KnowledgeItem> {
    const title = input.title.trim();
    if (!title) throw new UserError('Titre requis.');
    const url = input.url?.trim() || null;
    if (url) {
      if (!/^https?:\/\//i.test(url)) throw new UserError(`URL invalide : ${url}`);
      const dup = this.db
        .select()
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.url, url), isNull(knowledgeItems.deletedAt)))
        .get();
      if (dup) throw new UserError(`Déjà dans la bibliothèque : « ${dup.title} » (${dup.id.slice(0, 8)}).`);
    }
    const body = input.body?.trim() ?? '';
    const vector = await tryEmbed(this.embedder, `${title}\n${body}`, 'document', this.logger);
    const now = this.clock.now().toISOString();
    const id = newId();
    this.db.transaction(() => {
      this.db
        .insert(knowledgeItems)
        .values({
          id,
          type: input.type,
          title,
          body,
          url,
          category: input.category?.trim() || null,
          projectId: input.projectId ?? null,
          learningPathId: input.learningPathId ?? null,
          embedding: vector ? toBlob(vector) : null,
          embeddingModel: vector ? (this.embedder?.model ?? null) : null,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      this.setTags(id, input.tags ?? []);
    });
    return this.get(id);
  }

  get(idPrefix: string): KnowledgeItem {
    const row = pickByPrefix(this.activeRows(), idPrefix, 'Élément');
    return { ...row, tags: this.tagsOf([row.id]).get(row.id) ?? [] };
  }

  list(filter: { type?: KnowledgeType; tag?: string; category?: string; projectId?: string; learningPathId?: string } = {}): KnowledgeItem[] {
    const rows = this.activeRows();
    const tagMap = this.tagsOf(rows.map((r) => r.id));
    const tag = filter.tag ? normTag(filter.tag) : undefined;
    return rows
      .map((r) => ({ ...r, tags: tagMap.get(r.id) ?? [] }))
      .filter(
        (r) =>
          (!filter.type || r.type === filter.type) &&
          (!tag || r.tags.includes(tag)) &&
          (!filter.category || r.category?.toLowerCase() === filter.category.toLowerCase()) &&
          (!filter.projectId || r.projectId === filter.projectId) &&
          (!filter.learningPathId || r.learningPathId === filter.learningPathId),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async update(idPrefix: string, patch: Partial<Omit<KnowledgeInput, 'url'>>): Promise<KnowledgeItem> {
    const item = this.get(idPrefix);
    const title = patch.title?.trim() || item.title;
    const body = patch.body?.trim() ?? item.body;
    const textChanged = title !== item.title || body !== item.body;
    const vector = textChanged ? await tryEmbed(this.embedder, `${title}\n${body}`, 'document', this.logger) : undefined;
    this.db.transaction(() => {
      this.db
        .update(knowledgeItems)
        .set({
          title,
          body,
          type: patch.type ?? item.type,
          category: patch.category ?? item.category,
          projectId: patch.projectId ?? item.projectId,
          learningPathId: patch.learningPathId ?? item.learningPathId,
          ...(textChanged ? { embedding: vector ? toBlob(vector) : null, embeddingModel: vector ? (this.embedder?.model ?? null) : null } : {}),
          updatedAt: this.clock.now().toISOString(),
        })
        .where(eq(knowledgeItems.id, item.id))
        .run();
      if (patch.tags) this.setTags(item.id, patch.tags);
    });
    return this.get(item.id);
  }

  delete(idPrefix: string): KnowledgeItem {
    const item = this.get(idPrefix);
    this.db.update(knowledgeItems).set({ deletedAt: this.clock.now().toISOString() }).where(eq(knowledgeItems.id, item.id)).run();
    return item;
  }

  allTags(): { name: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const item of this.list()) for (const t of item.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  /** Hybrid search: full-text (bm25) and semantic rankings merged by reciprocal rank fusion. */
  async search(query: string, limit = 8): Promise<KnowledgeItem[]> {
    const scores = new Map<string, number>();
    const add = (ids: string[]) => ids.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + rank + 1)));

    const fts = ftsQuery(query);
    if (fts) {
      const rows = this.db.$client
        .prepare(
          `select k.id from knowledge_fts f join knowledge_items k on k.rowid = f.rowid
           where knowledge_fts match ? and k.deleted_at is null order by bm25(knowledge_fts, 3.0, 1.0) limit 20`,
        )
        .all(fts) as { id: string }[];
      add(rows.map((r) => r.id));
    }
    const vector = await tryEmbed(this.embedder, query, 'query', this.logger);
    if (vector && this.embedder) {
      const ranked = rankBySimilarity(vector, this.embedder.model, this.activeRows()).filter((r) => r.score > 0.3);
      add(ranked.slice(0, 20).map((r) => r.id));
    }
    const ids = [...scores].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
    const byId = new Map(this.list().map((i) => [i.id, i]));
    return ids.map((id) => byId.get(id)).filter((i): i is KnowledgeItem => i !== undefined);
  }

  async reindex(): Promise<number> {
    if (!this.embedder) return 0;
    const missing = this.activeRows().filter((r) => r.embeddingModel !== this.embedder?.model);
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      const vectors = await this.embedder.embed(batch.map((r) => `${r.title}\n${r.body}`), 'document');
      batch.forEach((r, n) =>
        this.db
          .update(knowledgeItems)
          .set({ embedding: toBlob(vectors[n] as Float32Array), embeddingModel: this.embedder?.model ?? null })
          .where(eq(knowledgeItems.id, r.id))
          .run(),
      );
    }
    return missing.length;
  }

  private activeRows() {
    return this.db.select().from(knowledgeItems).where(isNull(knowledgeItems.deletedAt)).all();
  }

  private setTags(itemId: string, names: string[]): void {
    this.db.delete(knowledgeTags).where(eq(knowledgeTags.itemId, itemId)).run();
    for (const name of new Set(names.map(normTag).filter(Boolean))) {
      this.db.insert(tags).values({ id: newId(), name }).onConflictDoNothing({ target: tags.name }).run();
      const tag = this.db.select().from(tags).where(eq(tags.name, name)).get();
      if (tag) this.db.insert(knowledgeTags).values({ itemId, tagId: tag.id }).onConflictDoNothing().run();
    }
  }

  private tagsOf(ids: string[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    if (ids.length === 0) return map;
    const rows = this.db
      .select({ itemId: knowledgeTags.itemId, name: tags.name })
      .from(knowledgeTags)
      .innerJoin(tags, eq(tags.id, knowledgeTags.tagId))
      .where(inArray(knowledgeTags.itemId, ids))
      .all();
    for (const r of rows) map.set(r.itemId, [...(map.get(r.itemId) ?? []), r.name].sort());
    return map;
  }
}
