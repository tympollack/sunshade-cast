import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { constantTimeEqual, evaluateInviteTokenState, hashInviteToken, verifyInviteToken } from '@digitalcanopy/cast-core';

const token = 'guest-invite-token-12345';
const now = new Date('2026-12-07T20:30:00.000Z');

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('guest caster invite token security', () => {
  it('hashes invite tokens with Web Crypto SHA-256', async () => {
    await expect(hashInviteToken(token)).resolves.toBe(sha256(token));
  });

  it('verifies a matching unexpired token', async () => {
    const result = await verifyInviteToken(token, {
      inviteTokenHash: sha256(token),
      expiresAt: '2026-12-08T20:30:00.000Z',
      revokedAt: null,
    }, now);
    expect(result).toEqual({ valid: true });
  });

  it('rejects hash mismatches without revealing token material', async () => {
    const result = await verifyInviteToken('wrong-token-value', {
      inviteTokenHash: sha256(token),
      expiresAt: '2026-12-08T20:30:00.000Z',
      revokedAt: null,
    }, now);
    expect(result).toEqual({ valid: false, reason: 'hash_mismatch' });
  });

  it('enforces expiry as strictly greater than now', async () => {
    expect(evaluateInviteTokenState({ expiresAt: now.toISOString(), revokedAt: null }, now)).toEqual({ valid: false, reason: 'expired' });
    expect(evaluateInviteTokenState({ expiresAt: '2026-12-07T20:30:00.001Z', revokedAt: null }, now)).toEqual({ valid: true });
  });

  it('enforces revocation before expiry checks', async () => {
    expect(evaluateInviteTokenState({ expiresAt: '2026-12-08T20:30:00.000Z', revokedAt: now.toISOString() }, now)).toEqual({ valid: false, reason: 'revoked' });
  });

  it('constant-time comparison returns true only for equal values', () => {
    expect(constantTimeEqual('a'.repeat(64), 'a'.repeat(64))).toBe(true);
    expect(constantTimeEqual('a'.repeat(64), 'b'.repeat(64))).toBe(false);
    expect(constantTimeEqual('a'.repeat(64), 'a'.repeat(63))).toBe(false);
  });
});
