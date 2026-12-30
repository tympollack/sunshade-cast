import { constantTimeEqual } from './inviteToken.js';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function normalizeHex(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Derives a deterministic HMAC-SHA256 read-only session token for OBS browser-source overlays.
 * Uses Web Crypto so it runs identically in Edge middleware, Node workers, and browsers.
 */
export async function deriveOverlaySessionToken(channelSlug: string, sessionId: string, secret: string): Promise<string> {
  if (!channelSlug || !sessionId || !secret) {
    throw new Error('channelSlug, sessionId, and secret are required to derive an overlay token.');
  }
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const payload = `${channelSlug.trim().toLowerCase()}:${sessionId.trim()}`;
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Verifies a presented overlay token against the expected HMAC-SHA256 digest in constant time.
 */
export async function verifyOverlaySessionToken(
  token: string,
  channelSlug: string,
  sessionId: string,
  secret: string,
): Promise<boolean> {
  if (!token || !channelSlug || !sessionId || !secret) return false;
  const expected = await deriveOverlaySessionToken(channelSlug, sessionId, secret);
  return constantTimeEqual(normalizeHex(token), normalizeHex(expected));
}
