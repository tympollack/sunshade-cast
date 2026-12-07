export interface InviteTokenState {
  inviteTokenHash: string;
  expiresAt: string | Date;
  revokedAt?: string | Date | null;
}

export type InviteTokenFailure = 'expired' | 'revoked' | 'hash_mismatch';
export type InviteTokenEvaluation = { valid: true } | { valid: false; reason: InviteTokenFailure };

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function normalizeHex(value: string): string {
  return value.trim().toLowerCase();
}

export function constantTimeEqual(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  const maxLength = Math.max(leftBytes.length, rightBytes.length);
  let difference = leftBytes.length === rightBytes.length ? 0 : 1;
  for (let index = 0; index < maxLength; index += 1) {
    difference |= (leftBytes[index % Math.max(leftBytes.length, 1)] ?? 0) ^ (rightBytes[index % Math.max(rightBytes.length, 1)] ?? 0);
  }
  return difference === 0;
}

export async function hashInviteToken(token: string): Promise<string> {
  if (!token || token.length < 8) throw new Error('Invite tokens must contain at least 8 characters before hashing.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return bytesToHex(new Uint8Array(digest));
}

function parseTimestamp(value: string | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function evaluateInviteTokenState(
  state: Pick<InviteTokenState, 'expiresAt' | 'revokedAt'>,
  now: Date = new Date(),
): InviteTokenEvaluation {
  if (parseTimestamp(state.revokedAt) !== null) return { valid: false, reason: 'revoked' };
  const expiresAt = parseTimestamp(state.expiresAt);
  if (expiresAt === null || expiresAt.getTime() <= now.getTime()) return { valid: false, reason: 'expired' };
  return { valid: true };
}

export async function verifyInviteToken(token: string, state: InviteTokenState, now: Date = new Date()): Promise<InviteTokenEvaluation> {
  const lifecycle = evaluateInviteTokenState(state, now);
  if (!lifecycle.valid) return lifecycle;
  const presentedHash = await hashInviteToken(token);
  if (!constantTimeEqual(normalizeHex(presentedHash), normalizeHex(state.inviteTokenHash))) {
    return { valid: false, reason: 'hash_mismatch' };
  }
  return { valid: true };
}
