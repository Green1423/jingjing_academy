/**
 * One-shot command approvals expire after 120 seconds in the backend. The
 * backend stamps each request with the same wall-clock deadline; these pure
 * helpers keep the UI from leaving a dead approval card after that deadline.
 */
export const COMMAND_APPROVAL_TIMEOUT_MS = 120_000;

export interface ExpiringApprovalRequest {
  requestId: string;
  expiresAtMs?: number | null;
}

/** Fill the deadline for legacy requests while preserving a backend deadline. */
export function normalizeCommandApprovalRequest<T extends ExpiringApprovalRequest>(
  request: T | null | undefined,
  now = Date.now(),
): T | null {
  if (!request) return null;
  const expires = request.expiresAtMs;
  if (typeof expires === 'number' && Number.isFinite(expires) && expires > 0) return request;
  return { ...request, expiresAtMs: now + COMMAND_APPROVAL_TIMEOUT_MS };
}

export function commandApprovalExpiresAt(
  request: Pick<ExpiringApprovalRequest, 'expiresAtMs'>,
  fallbackNow = Date.now(),
): number {
  const expires = request.expiresAtMs;
  return typeof expires === 'number' && Number.isFinite(expires) && expires > 0
    ? expires
    : fallbackNow + COMMAND_APPROVAL_TIMEOUT_MS;
}

export function isCommandApprovalExpired(
  request: Pick<ExpiringApprovalRequest, 'expiresAtMs'>,
  now = Date.now(),
): boolean {
  const expires = request.expiresAtMs;
  return typeof expires === 'number' && Number.isFinite(expires) && expires > 0 && now >= expires;
}

/** Backend reports a timed-out wait through the tool outcome, not a UI click. */
export function isApprovalTimeoutOutcome(outcome: { content?: string | null } | null | undefined): boolean {
  const content = String(outcome?.content ?? '');
  return /APPROVAL_TIMEOUT|APPROVAL_EXPIRED|等待用户审批超时|审批请求.{0,80}不存在或已过期/i.test(content);
}

/**
 * A missing/expired pending request is terminal and must dismiss the card.
 * Transport/IPC failures are not terminal and remain retryable.
 */
export function isTerminalApprovalError(error: unknown): boolean {
  const text = String(error);
  return /不存在或已过期|APPROVAL_(?:TIMEOUT|EXPIRED|NOT_FOUND)|already (?:resolved|expired)|no longer pending/i.test(text);
}
