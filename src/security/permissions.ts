import { eq } from 'drizzle-orm';
import type { Clock } from '../core/clock.js';
import { UserError } from '../core/errors.js';
import { type Db, first } from '../db/client.js';
import { permissionLevels, permissions, type PermissionLevel } from './schema.js';

/**
 * auto    : Kuro acts directly.
 * propose : Kuro may only suggest; the owner must accept.
 * confirm : Kuro asks for explicit confirmation before acting.
 * Unknown capabilities fall back to `confirm`.
 */
export class PermissionService {
  private readonly defaults = new Map<string, { level: PermissionLevel; description: string }>();

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
  ) {}

  /** Modules declare their capabilities with a safe default. */
  register(capability: string, level: PermissionLevel, description: string): void {
    this.defaults.set(capability, { level, description });
  }

  async level(capability: string): Promise<PermissionLevel> {
    const row = await this.db.select().from(permissions).where(eq(permissions.capability, capability)).then(first);
    return row?.level ?? this.defaults.get(capability)?.level ?? 'confirm';
  }

  async set(capability: string, level: string): Promise<void> {
    if (!this.defaults.has(capability)) throw new UserError(`Capacité inconnue : ${capability}`);
    if (!permissionLevels.includes(level as PermissionLevel)) throw new UserError(`Niveau invalide : ${level}`);
    const updatedAt = this.clock.now().toISOString();
    await this.db
      .insert(permissions)
      .values({ capability, level: level as PermissionLevel, updatedAt })
      .onConflictDoUpdate({ target: permissions.capability, set: { level: level as PermissionLevel, updatedAt } });
  }

  /** Back to the module's default level. */
  async reset(capability: string): Promise<void> {
    if (!this.defaults.has(capability)) throw new UserError(`Capacité inconnue : ${capability}`);
    await this.db.delete(permissions).where(eq(permissions.capability, capability));
  }

  async list(): Promise<{ capability: string; level: PermissionLevel; description: string; isDefault: boolean }[]> {
    const overrides = new Map((await this.db.select().from(permissions)).map((r) => [r.capability, r.level]));
    return [...this.defaults.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([capability, d]) => ({
        capability,
        level: overrides.get(capability) ?? d.level,
        description: d.description,
        isDefault: !overrides.has(capability),
      }));
  }
}
