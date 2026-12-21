import { z } from 'zod';
import type { Logger } from '../core/logger.js';
import { errorMessage, UserError } from '../core/errors.js';
import type { AuditService } from '../security/audit.js';
import type { ConfirmationService, PendingConfirmation } from '../security/confirmations.js';
import type { ActionGate } from '../security/gate.js';
import type { PermissionService } from '../security/permissions.js';
import type { PermissionLevel } from '../security/schema.js';
import type { ToolCall, ToolSpec } from './provider/types.js';

export interface Tool<A = unknown> {
  name: string;
  description: string;
  /** Permission capability; read-only tools use an `auto` capability. */
  capability: string;
  defaultLevel: PermissionLevel;
  schema: z.ZodType<A>;
  /** One-line human summary shown when confirmation is required. */
  // Method syntax (bivariant) so a Tool<X> can be stored in the Tool<unknown> registry.
  summary(args: A): string;
  run(args: A): unknown;
}

/** Helper keeping the args type inferred from the schema. */
export const defineTool = <S extends z.ZodType>(t: Tool<z.infer<S>> & { schema: S }): Tool<z.infer<S>> => t;

export interface ToolOutcome {
  content: string;
  confirmation?: PendingConfirmation;
}

export class ToolRegistry {
  private readonly tools = new Map<string, Tool>();

  constructor(
    private readonly permissions: PermissionService,
    private readonly gate: ActionGate,
    private readonly confirmations: ConfirmationService,
    private readonly audit: AuditService,
    private readonly logger: Logger,
  ) {}

  register(...tools: Tool[]): void {
    for (const tool of tools) {
      if (this.tools.has(tool.name)) throw new Error(`Duplicate tool: ${tool.name}`);
      this.tools.set(tool.name, tool);
      this.permissions.register(tool.capability, tool.defaultLevel, tool.description);
    }
  }

  specs(): ToolSpec[] {
    return [...this.tools.values()].map((t) => {
      const { $schema: _ignored, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>;
      return { name: t.name, description: t.description, parameters };
    });
  }

  /** Executes a tool call requested by the model, through the permission gate. */
  async execute(call: ToolCall): Promise<ToolOutcome> {
    const tool = this.tools.get(call.name);
    if (!tool) return { content: JSON.stringify({ error: `Outil inconnu : ${call.name}` }) };
    const parsed = tool.schema.safeParse(call.args);
    if (!parsed.success) return { content: JSON.stringify({ error: `Arguments invalides : ${parsed.error.message}` }) };

    const summary = tool.summary(parsed.data);
    const decision = await this.gate.request({
      capability: tool.capability,
      action: tool.name,
      summary,
      payload: parsed.data,
    });
    if (decision.kind === 'suggest_only')
      return {
        content: JSON.stringify({
          status: 'not_permitted',
          message: `Niveau "propose" pour ${tool.capability} : décris l'action au propriétaire sans l'exécuter.`,
        }),
      };
    if (decision.kind === 'needs_confirmation')
      return {
        confirmation: decision.confirmation,
        content: JSON.stringify({
          status: 'awaiting_confirmation',
          message: `Action en attente de confirmation par le propriétaire : ${summary}`,
        }),
      };
    return { content: await this.run(tool, parsed.data, 'kuro') };
  }

  /** Runs an action the owner approved. */
  async executeConfirmed(confirmationId: string, approve: boolean): Promise<string> {
    const c = await this.confirmations.resolve(confirmationId, approve);
    if (!approve) {
      await this.audit.record({ actor: 'user', action: c.action, capability: c.capability, payload: c.payload, result: 'denied' });
      return `Annulé : ${c.summary}`;
    }
    const tool = this.tools.get(c.action);
    if (!tool) throw new UserError(`Outil inconnu : ${c.action}`);
    const parsed = tool.schema.parse(c.payload);
    const out = await this.run(tool, parsed, 'user');
    const failed = (JSON.parse(out) as { error?: unknown }).error;
    return typeof failed === 'string' ? `Échec : ${c.summary}\n${failed}` : `Fait : ${c.summary}\n${out}`;
  }

  private async run(tool: Tool, args: unknown, actor: 'kuro' | 'user'): Promise<string> {
    const base = { actor, action: tool.name, capability: tool.capability, payload: args };
    try {
      const result = await tool.run(args);
      await this.audit.record({ ...base, result: 'ok' });
      return JSON.stringify(result ?? { ok: true });
    } catch (err) {
      await this.audit.record({ ...base, result: 'error' });
      if (!(err instanceof UserError)) this.logger.error({ err, tool: tool.name }, 'Tool failed');
      return JSON.stringify({ error: errorMessage(err) });
    }
  }
}
