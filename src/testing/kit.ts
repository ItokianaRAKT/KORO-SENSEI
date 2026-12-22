import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServices } from '../app/container.js';
import { FakeClock } from '../core/clock.js';
import { loadConfig } from '../core/config.js';
import { silentLogger } from '../core/logger.js';
import { FakeEmbedder, FakeLLM } from './ai.js';
import type { Db } from '../db/client.js';
import { createTestDb } from './db.js';
import { FakeCalendar } from './calendar.js';
import { FakeFetch } from './http.js';
import { FakeTaskList } from './tasklist.js';
import { FakeNotifier } from './notifier.js';
import { FakeSearch } from './search.js';

export const OWNER_ID = 'owner-1';

/**
 * Real composition root on a fresh in-memory PostgreSQL (PGlite) database, with fake AI and clock.
 * Pass the `db` of another kit to simulate a restart on the same database.
 * Starts at 2026-12-21 08:00 local (Indian/Antananarivo) by default.
 */
export async function createTestKit(start = '2026-12-21T05:00:00Z', env: Record<string, string> = {}, existing?: Db) {
  const db = existing ?? (await createTestDb());
  const config = loadConfig({
    DISCORD_OWNER_ID: OWNER_ID,
    TIMEZONE: 'Indian/Antananarivo',
    AI_DAILY_TOKEN_BUDGET: '0',
    PERSONALITY_PATH: join(mkdtempSync(join(tmpdir(), 'koro-')), 'personality.txt'),
    ...env,
  });
  const clock = new FakeClock(start);
  const fakeLlm = new FakeLLM();
  const fakeEmbedder = new FakeEmbedder();
  const fakeSearch = new FakeSearch();
  const fakeFetch = new FakeFetch();
  const fakeCalendar = new FakeCalendar();
  const fakeTaskList = new FakeTaskList(clock);
  const services = await createServices({
    config,
    db,
    clock,
    logger: silentLogger,
    llm: fakeLlm,
    embedder: fakeEmbedder,
    search: fakeSearch,
    fetch: fakeFetch.fetch,
    calendarPort: fakeCalendar,
    taskListPort: fakeTaskList,
  });
  // Scripted LLM tests must opt in: extraction would consume scripted steps.
  await services.memory.setAutoExtract(false);
  // Same for the daily routines (their notifications and AI calls); routine tests turn them back on.
  for (const kind of ['briefing', 'review'] as const) await services.routines.configure(kind, { enabled: false });
  const notifier = new FakeNotifier();
  services.notifications.attach(notifier);
  /** Advances the fake clock and runs due jobs and notifications. */
  const advance = async (ms: number) => {
    clock.advance(ms);
    await services.scheduler.tick();
    await services.notifications.flush();
  };
  return { ...services, clock, ai: fakeLlm, fakeEmbedder, fakeSearch, fakeFetch, fakeCalendar, fakeTaskList, notifier, advance, store: services.conversations };
}

export type TestKit = Awaited<ReturnType<typeof createTestKit>>;
