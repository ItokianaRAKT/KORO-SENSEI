import type { AuditService } from './audit.js';
import type { ConfirmationService, PendingConfirmation } from './confirmations.js';
import type { PermissionService } from './permissions.js';

export type GateDecision =
  | { kind: 'allowed' }
  | { kind: 'suggest_only' } // level `propose`: Kuro may describe the action, never perform it
  | { kind: 'needs_confirmation'; confirmation: PendingConfirmation };

export interface GateRequest {
  capability: string;
  action: string;
  summary: string;
  payload: unknown;
}

/** Single checkpoint for every action Kuro initiates (AI tools, proactive initiatives). */
export class ActionGate {
  constructor(
    private readonly permissions: PermissionService,
    private readonly confirmations: ConfirmationService,
    private readonly audit: AuditService,
  ) {}

  request(req: GateRequest): GateDecision {
    const level = this.permissions.level(req.capability);
    const base = { actor: 'kuro' as const, action: req.action, capability: req.capability, payload: req.payload };
    if (level === 'auto') return { kind: 'allowed' };
    if (level === 'propose') {
      this.audit.record({ ...base, result: 'denied' });
      return { kind: 'suggest_only' };
    }
    const confirmation = this.confirmations.create(req);
    this.audit.record({ ...base, targetType: 'confirmation', targetId: confirmation.id, result: 'pending' });
    return { kind: 'needs_confirmation', confirmation };
  }
}
