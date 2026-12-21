-- Accent-insensitive full-text search over knowledge items (no extension needed: translate() is immutable).
-- The character maps must match ACCENTS / PLAIN in src/modules/knowledge/search.ts (checked by a test).
ALTER TABLE "knowledge_items" ADD COLUMN "search" tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('simple', translate(lower("title"), 'àáâãäåāăąçćčďèéêëēĕėęěìíîïīĭįıñńňòóôõöøōŏőœùúûüūŭůűųýÿźżž', 'aaaaaaaaacccdeeeeeeeeeiiiiiiiinnnoooooooooouuuuuuuuuyyzzz')), 'A') ||
  setweight(to_tsvector('simple', translate(lower("body"), 'àáâãäåāăąçćčďèéêëēĕėęěìíîïīĭįıñńňòóôõöøōŏőœùúûüūŭůűųýÿźżž', 'aaaaaaaaacccdeeeeeeeeeiiiiiiiinnnoooooooooouuuuuuuuuyyzzz')), 'B')
) STORED;
--> statement-breakpoint
CREATE INDEX "knowledge_items_search_idx" ON "knowledge_items" USING gin ("search");
