import type { AuditService } from './audit.js';
import type { ConfirmationService, PendingConfirmation } from './confirmations.js';
import type { PermissionService } from './permissions.js';

export type GateDecision =
  | { kind: 'allowed' }
  | { kind: 'suggest_only' } // level `propose`: Koro may describe the action, never perform it
  | { kind: 'needs_confirmation'; confirmation: PendingConfirmation };

export interface GateRequest {
  capability: string;
  action: string;
  summary: string;
  payload: unknown;
}

/** Single checkpoint for every action Koro initiates (AI tools, proactive initiatives). */
export class ActionGate {
  constructor(
    private readonly permissions: PermissionService,
    private readonly confirmations: ConfirmationService,
    private readonly audit: AuditService,
  ) {}

  async request(req: GateRequest): Promise<GateDecision> {
    const level = await this.permissions.level(req.capability);
    const base = { actor: 'koro' as const, action: req.action, capability: req.capability, payload: req.payload };
    if (level === 'auto') return { kind: 'allowed' };
    if (level === 'propose') {
      await this.audit.record({ ...base, result: 'denied' });
      return { kind: 'suggest_only' };
    }
    const confirmation = await this.confirmations.create(req);
    await this.audit.record({ ...base, targetType: 'confirmation', targetId: confirmation.id, result: 'pending' });
    return { kind: 'needs_confirmation', confirmation };
  }
}
