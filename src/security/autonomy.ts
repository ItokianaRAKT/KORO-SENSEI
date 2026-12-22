import type { Clock } from '../core/clock.js';
import type { SettingsService } from '../core/settings.js';
import type { AuditService } from './audit.js';

const KEY = 'autonomy.initiatives_paused_until';
const FOREVER = 'indefinite';

/**
 * Koro's own initiatives (hourly monitoring, daily routines, periodic reviews) can be suspended by the owner,
 * for a while or until resumed. Reminders and requested watches are not initiatives and keep running.
 */
export class AutonomyService {
  constructor(
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly audit: AuditService,
  ) {}

  async pauseInitiatives(until?: Date, actor: 'user' | 'koro' = 'user'): Promise<void> {
    await this.settings.set(KEY, until ? until.toISOString() : FOREVER);
    await this.audit.record({ actor, action: 'initiatives_pause', payload: { until: until?.toISOString() ?? FOREVER }, result: 'ok' });
  }

  async resumeInitiatives(actor: 'user' | 'koro' = 'user'): Promise<void> {
    await this.settings.set(KEY, '');
    await this.audit.record({ actor, action: 'initiatives_resume', result: 'ok' });
  }

  /** null when initiatives are active; 'indefinite' or the end of the pause otherwise. */
  async initiativesPausedUntil(): Promise<Date | 'indefinite' | null> {
    const v = await this.settings.get(KEY, '');
    if (!v) return null;
    if (v === FOREVER) return 'indefinite';
    const until = new Date(v);
    return until > this.clock.now() ? until : null;
  }

  async initiativesActive(): Promise<boolean> {
    return (await this.initiativesPausedUntil()) === null;
  }
}
