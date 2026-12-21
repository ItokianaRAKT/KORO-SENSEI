import { UserError } from '../core/errors.js';

export const integrationErrorKinds = ['auth', 'forbidden', 'not_found', 'conflict', 'rate_limited', 'unavailable', 'invalid', 'not_configured'] as const;
export type IntegrationErrorKind = (typeof integrationErrorKinds)[number];

const labels: Record<IntegrationErrorKind, string> = {
  auth: 'autorisation expirée ou révoquée, reconnecte le service avec `/integrations`',
  forbidden: 'accès refusé',
  not_found: 'élément introuvable',
  conflict: 'modifié entre-temps ailleurs',
  rate_limited: 'trop de requêtes, réessaie plus tard',
  unavailable: 'service momentanément indisponible',
  invalid: 'requête refusée',
  not_configured: 'non configuré',
};

/** Actionable explanations for known provider codes, shown instead of a guess. */
const hints: Record<string, string> = {
  SERVICE_DISABLED: 'l’API n’est pas activée dans ton projet Google Cloud : active « Google Calendar API » et « Google Tasks API », attends quelques minutes puis réessaie',
  ACCESS_TOKEN_SCOPE_INSUFFICIENT: 'autorisation incomplète : relance `/integrations connecter-google` et coche toutes les cases sur l’écran de Google',
  restricted_resource: 'page non partagée avec l’intégration : dans Notion, menu … → Connexions → ajoute l’intégration',
};

/** Normalised error of every external integration; safe to show to the owner. */
export class IntegrationError extends UserError {
  constructor(
    readonly provider: string,
    readonly kind: IntegrationErrorKind,
    readonly detail?: string,
    readonly status?: number,
  ) {
    super(`${provider} : ${labels[kind]}${detail ? ` (${detail})` : ''}${detail && hints[detail] ? ` — ${hints[detail]}` : ''}`);
  }
}

export function kindFromStatus(status: number): IntegrationErrorKind {
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 410) return 'not_found';
  if (status === 409 || status === 412) return 'conflict';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  return 'invalid';
}
