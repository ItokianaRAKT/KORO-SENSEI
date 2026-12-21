/** Error safe to show to the owner as-is. */
export class UserError extends Error {
  override readonly name = 'UserError';
}

export class NotFoundError extends UserError {
  constructor(what: string, id: string) {
    super(`${what} introuvable : ${id}`);
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
