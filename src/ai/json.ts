import type { z } from 'zod';
import { UserError } from '../core/errors.js';
import type { AiPurpose, LLM } from './provider/types.js';

/** One JSON-mode call validated by a Zod schema. Invalid output becomes a readable error. */
export async function askJson<S extends z.ZodType>(
  llm: LLM,
  req: { purpose: AiPurpose; system: string; user: string; schema: S; maxOutputTokens?: number },
): Promise<z.infer<S>> {
  const res = await llm.complete({
    purpose: req.purpose,
    json: true,
    system: req.system,
    messages: [{ role: 'user', content: req.user }],
    maxOutputTokens: req.maxOutputTokens,
  });
  let data: unknown;
  try {
    data = JSON.parse(res.text);
  } catch {
    throw new UserError('Réponse de l’IA illisible (JSON invalide). Réessaie.');
  }
  const parsed = req.schema.safeParse(data);
  if (!parsed.success) throw new UserError('Réponse de l’IA incomplète. Réessaie.');
  return parsed.data;
}
