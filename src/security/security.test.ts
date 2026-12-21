import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../core/clock.js';
import { createTestDb } from '../testing/db.js';
import { AuditService } from './audit.js';
import { ConfirmationService } from './confirmations.js';
import { ActionGate } from './gate.js';
import { isOwner } from './owner.js';
import { PermissionService } from './permissions.js';

let clock: FakeClock;
let perms: PermissionService;
let confirmations: ConfirmationService;
let audit: AuditService;
let gate: ActionGate;

beforeEach(() => {
  const db = createTestDb();
  clock = new FakeClock('2026-12-21T04:00:00Z');
  perms = new PermissionService(db, clock);
  confirmations = new ConfirmationService(db, clock);
  audit = new AuditService(db, clock);
  gate = new ActionGate(perms, confirmations, audit);
  perms.register('task.create', 'auto', 'Créer une tâche');
  perms.register('memory.delete', 'confirm', 'Supprimer un souvenir');
  perms.register('plan.apply', 'propose', 'Appliquer un plan');
});

describe('owner', () => {
  it('accepts only the configured owner', () => {
    expect(isOwner('42', '42')).toBe(true);
    expect(isOwner('43', '42')).toBe(false);
    expect(isOwner('42', undefined)).toBe(false);
  });
});

describe('permissions', () => {
  it('uses defaults, overrides, and confirm for unknown capabilities', () => {
    expect(perms.level('task.create')).toBe('auto');
    expect(perms.level('unknown.thing')).toBe('confirm');
    perms.set('task.create', 'confirm');
    expect(perms.level('task.create')).toBe('confirm');
    expect(perms.list().find((p) => p.capability === 'task.create')).toMatchObject({ isDefault: false });
  });

  it('rejects unknown capabilities and levels', () => {
    expect(() => perms.set('nope', 'auto')).toThrow(/inconnue/);
    expect(() => perms.set('task.create', 'yolo')).toThrow(/invalide/);
  });
});

describe('gate', () => {
  const req = (capability: string) => ({ capability, action: 'x', summary: 's', payload: { a: 1 } });

  it('allows auto, refuses propose, defers confirm', () => {
    expect(gate.request(req('task.create')).kind).toBe('allowed');
    expect(gate.request(req('plan.apply')).kind).toBe('suggest_only');
    const d = gate.request(req('memory.delete'));
    expect(d.kind).toBe('needs_confirmation');
    expect(audit.recent().map((e) => e.result)).toEqual(['pending', 'denied']);
  });
});

describe('confirmations', () => {
  it('resolves exactly once', () => {
    const c = confirmations.create({ action: 'a', capability: 'c', summary: 's', payload: {} });
    expect(confirmations.resolve(c.id, true).status).toBe('approved');
    expect(() => confirmations.resolve(c.id, true)).toThrow(/déjà traitée/);
  });

  it('expires after the TTL', () => {
    const c = confirmations.create({ action: 'a', capability: 'c', summary: 's', payload: {} }, 1000);
    clock.advance(1000);
    expect(confirmations.pending()).toHaveLength(0);
    expect(() => confirmations.resolve(c.id, true)).toThrow(/expirée/);
  });

  it('reports unknown ids', () => {
    expect(() => confirmations.resolve('missing', false)).toThrow(/introuvable/);
  });
});
