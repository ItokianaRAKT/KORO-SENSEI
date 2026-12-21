import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConversationStore } from '../ai/conversation.js';
import { Orchestrator } from '../ai/orchestrator.js';
import { PersonalitySource } from '../ai/personality.js';
import { ToolRegistry } from '../ai/tools.js';
import { FakeClock } from '../core/clock.js';
import { silentLogger } from '../core/logger.js';
import { SettingsService } from '../core/settings.js';
import { TimeZone } from '../core/time.js';
import { AuditService } from '../security/audit.js';
import { ConfirmationService } from '../security/confirmations.js';
import { ActionGate } from '../security/gate.js';
import { PermissionService } from '../security/permissions.js';
import { FakeLLM } from './ai.js';
import { createTestDb } from './db.js';

/** Wires the shared core on an in-memory database. 2026-12-21 08:00 local by default. */
export function createTestKit(start = '2026-12-21T05:00:00Z') {
  const db = createTestDb();
  const clock = new FakeClock(start);
  const tz = new TimeZone('Indian/Antananarivo');
  const logger = silentLogger;
  const settings = new SettingsService(db, clock);
  const permissions = new PermissionService(db, clock);
  const audit = new AuditService(db, clock);
  const confirmations = new ConfirmationService(db, clock);
  const gate = new ActionGate(permissions, confirmations, audit);
  const tools = new ToolRegistry(permissions, gate, confirmations, audit, logger);
  const store = new ConversationStore(db, clock);
  const personality = new PersonalitySource(join(mkdtempSync(join(tmpdir(), 'kuro-')), 'personality.txt'), logger);
  const llm = new FakeLLM();
  const orchestrator = new Orchestrator({ llm, tools, store, personality, clock, tz, logger });
  return { db, clock, tz, logger, settings, permissions, audit, confirmations, gate, tools, store, personality, llm, orchestrator };
}

export type TestKit = ReturnType<typeof createTestKit>;
