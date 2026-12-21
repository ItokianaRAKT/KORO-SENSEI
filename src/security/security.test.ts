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

beforeEach(async () => {
  const db = (await createTestDb());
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
  it('uses defaults, overrides, and confirm for unknown capabilities', async () => {
    expect(await perms.level('task.create')).toBe('auto');
    expect(await perms.level('unknown.thing')).toBe('confirm');
    await perms.set('task.create', 'confirm');
    expect(await perms.level('task.create')).toBe('confirm');
    expect((await perms.list()).find((p) => p.capability === 'task.create')).toMatchObject({ isDefault: false });
  });

  it('rejects unknown capabilities and levels', async () => {
    await expect(perms.set('nope', 'auto')).rejects.toThrow(/inconnue/);
    await expect(perms.set('task.create', 'yolo')).rejects.toThrow(/invalide/);
  });
});

describe('gate', () => {
  const req = (capability: string) => ({ capability, action: 'x', summary: 's', payload: { a: 1 } });

  it('allows auto, refuses propose, defers confirm', async () => {
    expect((await gate.request(req('task.create'))).kind).toBe('allowed');
    expect((await gate.request(req('plan.apply'))).kind).toBe('suggest_only');
    const d = await gate.request(req('memory.delete'));
    expect(d.kind).toBe('needs_confirmation');
    expect((await audit.recent()).map((e) => e.result)).toEqual(['pending', 'denied']);
  });
});

describe('confirmations', () => {
  it('resolves exactly once', async () => {
    const c = await confirmations.create({ action: 'a', capability: 'c', summary: 's', payload: {} });
    expect((await confirmations.resolve(c.id, true)).status).toBe('approved');
    await expect(confirmations.resolve(c.id, true)).rejects.toThrow(/déjà traitée/);
  });

  it('expires after the TTL', async () => {
    const c = await confirmations.create({ action: 'a', capability: 'c', summary: 's', payload: {} }, 1000);
    clock.advance(1000);
    expect(await confirmations.pending()).toHaveLength(0);
    await expect(confirmations.resolve(c.id, true)).rejects.toThrow(/expirée/);
  });

  it('reports unknown ids', async () => {
    await expect(confirmations.resolve('missing', false)).rejects.toThrow(/introuvable/);
  });
});
