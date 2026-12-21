import { and, eq, gt, gte, sql } from 'drizzle-orm';
import type { LLM } from '../../ai/provider/types.js';
import type { Clock } from '../../core/clock.js';
import { errorMessage } from '../../core/errors.js';
import type { Logger } from '../../core/logger.js';
import type { TimeZone } from '../../core/time.js';
import { first, type Db } from '../../db/client.js';
import type { PlanningService } from '../../modules/planning/service.js';
import type { AutonomyService } from '../../security/autonomy.js';
import type { ActionGate } from '../../security/gate.js';
import type { Scheduler } from '../jobs/scheduler.js';
import type { NotificationService } from '../notifications/service.js';
import type { OutgoingMessage } from '../notifications/notifier.js';
import { detectors, type DetectorDeps, type Finding } from './detectors.js';
import { detections, monitorCycles } from './schema.js';

export const FIRST_HOUR = 7;
export const LAST_HOUR = 23;
/** Hard cap on AI escalations per local day, whatever happens. */
export const MAX_AI_ESCALATIONS_PER_DAY = 6;

type Decision = (typeof detections.$inferInsert)['decision'];

export interface CycleResult {
  slot: string;
  findings: Finding[];
  escalated: boolean;
}

/**
 * Hourly proactive cycle (07:00–23:00 local): deterministic detectors, dedupe by fingerprint and cooldown,
 * one grouped notification per cycle, AI only for serious situations and within a daily cap.
 */
export class MonitoringService {
  constructor(
    private readonly deps: {
      db: Db;
      clock: Clock;
      tz: TimeZone;
      logger: Logger;
      llm: LLM;
      scheduler: Scheduler;
      notifications: NotificationService;
      gate: ActionGate;
      planning: PlanningService;
      detectorDeps: DetectorDeps;
      autonomy: AutonomyService;
    },
  ) {
    deps.scheduler.register('monitor.cycle', async () => void (await this.runCycle()));
  }

  /** Creates the hourly job once (idempotent). */
  async install(): Promise<void> {
    await this.deps.scheduler.ensureRecurring({
      type: 'monitor.cycle',
      dedupeKey: 'monitor.cycle',
      recurrence: { kind: 'hourly', fromHour: FIRST_HOUR, toHour: LAST_HOUR, minute: 0 },
    });
  }

  /** Runs the cycle of the current hour slot; idempotent per slot. */
  async runCycle(): Promise<CycleResult | null> {
    const { db, clock, tz, logger } = this.deps;
    const now = clock.now();
    const hour = tz.localHour(now);
    if (hour < FIRST_HOUR || hour > LAST_HOUR) return null; // a late run after downtime outside the window
    if (!(await this.deps.autonomy.initiativesActive())) return null; // suspended by the owner
    const slot = tz.hourSlot(now);
    await db.insert(monitorCycles).values({ slot, startedAt: now.toISOString() }).onConflictDoNothing();
    const cycle = await db.select().from(monitorCycles).where(eq(monitorCycles.slot, slot)).then(first);
    if (cycle?.finishedAt) return null;

    const found = await this.detect();
    const isNew = await Promise.all(found.map((f) => this.isNew(f, now)));
    const fresh = found.filter((_, i) => isNew[i]).sort((a, b) => b.severity - a.severity);
    let escalated = false;
    if (fresh.length > 0) {
      const decisions = new Map<string, Decision>();
      const extra: string[] = [];
      const confirmations: OutgoingMessage['confirmations'] = [];
      for (const f of fresh) {
        decisions.set(f.fingerprint, 'notify');
        if (f.detector === 'overload_today') {
          const r = await this.proposePlan(f.subjectId);
          decisions.set(f.fingerprint, r.decision);
          extra.push(r.text);
          if (r.confirmation) confirmations.push(r.confirmation);
        }
      }
      const advice = await this.escalate(fresh);
      escalated = advice !== undefined;
      const local = tz.local(now).toFormat('HH:mm');
      const content = [`🔔 **Point de ${local}**`, ...fresh.map((f) => `• ${f.message}`), ...extra, ...(advice ? ['', `💡 ${advice}`] : [])].join('\n');
      // Enqueue first: the key makes a re-run of an interrupted cycle harmless.
      await this.deps.notifications.enqueue({ dedupeKey: `monitor:${slot}`, kind: 'proactive', content, confirmations });
      await db.transaction(async () => {
        for (const f of fresh)
          await db
            .insert(detections)
            .values({
              at: now.toISOString(),
              slot,
              detector: f.detector,
              subjectType: f.subjectType,
              subjectId: f.subjectId,
              fingerprint: f.fingerprint,
              severity: f.severity,
              message: f.message,
              decision: decisions.get(f.fingerprint) ?? 'notify',
              cooldownUntil: f.cooldownMs ? new Date(now.getTime() + f.cooldownMs).toISOString() : null,
            })
            .onConflictDoNothing();
      });
    }
    await db
      .update(monitorCycles)
      .set({ finishedAt: clock.now().toISOString(), findingsCount: fresh.length, aiCalls: escalated ? 1 : 0 })
      .where(eq(monitorCycles.slot, slot));
    logger.info({ slot, findings: fresh.length, escalated }, 'Monitoring cycle done');
    return { slot, findings: fresh, escalated };
  }

  recentDetections(limit = 20) {
    return this.deps.db.select().from(detections).orderBy(sql`${detections.id} desc`).limit(limit);
  }

  private async detect(): Promise<Finding[]> {
    const out: Finding[] = [];
    for (const [name, detector] of Object.entries(detectors)) {
      try {
        out.push(...(await detector(this.deps.detectorDeps)));
      } catch (err) {
        this.deps.logger.error({ err, detector: name }, 'Detector failed');
      }
    }
    return out;
  }

  private async isNew(f: Finding, now: Date): Promise<boolean> {
    const { db } = this.deps;
    if (await db.select({ id: detections.id }).from(detections).where(eq(detections.fingerprint, f.fingerprint)).then(first)) return false;
    const cooling = await db
      .select({ id: detections.id })
      .from(detections)
      .where(and(eq(detections.detector, f.detector), eq(detections.subjectId, f.subjectId), gt(detections.cooldownUntil, now.toISOString())))
      .then(first);
    return !cooling;
  }

  /** Overload: propose today's plan; the permission level decides act / propose / confirm. */
  private async proposePlan(date: string): Promise<{ decision: Decision; text: string; confirmation?: { id: string; summary: string } }> {
    try {
      const plan = await this.deps.planning.propose('daily', date);
      const summary = 'Accepter le plan du jour proposé (rappels de début de bloc)';
      const g = await this.deps.gate.request({ capability: 'plan.apply', action: 'plan_accept', summary, payload: { id: plan.id } });
      if (g.kind === 'allowed') {
        const r = await this.deps.planning.accept(plan.id);
        return { decision: 'act', text: `→ Plan du jour accepté automatiquement (${r.reminders} rappels).` };
      }
      if (g.kind === 'needs_confirmation')
        return { decision: 'propose', text: '→ J’ai préparé un plan du jour : `/planning jour` pour le voir.', confirmation: { id: g.confirmation.id, summary } };
      return { decision: 'propose', text: '→ Suggestion : `/planning jour` pour réorganiser la journée.' };
    } catch (err) {
      this.deps.logger.warn({ err }, 'Plan proposal failed');
      return { decision: 'notify', text: '' };
    }
  }

  /** AI only when it is worth it: a severe finding or several at once, and within the daily cap. */
  private async escalate(findings: Finding[]): Promise<string | undefined> {
    if (!findings.some((f) => f.severity === 3) && findings.length < 3) return undefined;
    const { db, tz, clock, llm, logger } = this.deps;
    const dayStart = tz.local(clock.now()).startOf('day').toFormat("yyyy-MM-dd'T'HH");
    const used = (
      await db
        .select({ n: sql<number>`coalesce(sum(${monitorCycles.aiCalls}), 0)::int` })
        .from(monitorCycles)
        .where(gte(monitorCycles.slot, dayStart))
        .then(first)
    )?.n;
    if ((used ?? 0) >= MAX_AI_ESCALATIONS_PER_DAY) return undefined;
    try {
      const res = await llm.complete({
        purpose: 'analysis',
        system:
          'Tu es le coach personnel du propriétaire. À partir des signaux ci-dessous, donne 1 à 3 actions concrètes et priorisées pour les prochaines heures. 4 lignes maximum, en français, sans répéter la liste.',
        messages: [{ role: 'user', content: findings.map((f) => `- [gravité ${f.severity}] ${f.message}`).join('\n') }],
        maxOutputTokens: 300,
      });
      return res.text.trim() || undefined;
    } catch (err) {
      logger.warn({ err: errorMessage(err) }, 'Escalation failed; deterministic message only');
      return undefined;
    }
  }
}
