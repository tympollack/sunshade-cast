import { describe, expect, it } from 'vitest';
import { deriveOverlaySessionToken, hashInviteToken } from '@digitalcanopy/cast-core';
import {
  authorizeConsoleAccess,
  authorizeGuestCasterForChannel,
  authorizeOverlayOrConsoleRead,
  authorizeOverlayReadOnly,
  authorizeProducerForChannel,
  extractInviteToken,
  getGuestInviteCookieName,
  type ChannelAuthRow,
  type GuestCasterAuthRow,
} from '@cast-web/lib/authGuard';

const CHANNEL: ChannelAuthRow = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'tenant-zero',
  tenant_id: '22222222-2222-4222-8222-222222222222',
  owner_user_id: '33333333-3333-4333-8333-333333333333',
};

const NOW = new Date('2026-12-30T12:00:00.000Z');
const FUTURE = '2026-12-31T12:00:00.000Z';
const PAST = '2026-12-29T12:00:00.000Z';
const VALID_TOKEN = 'guest_secret_invite_token_123456';

describe('cast-web auth guards', () => {
  it('authorizes channel owner producer via SSO user lookup', async () => {
    const req = new Request('https://cast-stag.sunshade.icu/console/tenant-zero');
    const result = await authorizeProducerForChannel(req, 'tenant-zero', {
      getProducerUser: async () => ({ user: { id: CHANNEL.owner_user_id! }, error: null }),
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
    });
    expect(result).toEqual({
      ok: true,
      mode: 'producer',
      userId: CHANNEL.owner_user_id,
      channelId: CHANNEL.id,
      tenantId: CHANNEL.tenant_id,
    });
  });

  it('authorizes producer by matching tenant_id and rejects non-owners with 403', async () => {
    const req = new Request('https://cast-stag.sunshade.icu/console/tenant-zero');
    const sameTenant = await authorizeProducerForChannel(req, 'tenant-zero', {
      getProducerUser: async () => ({ user: { id: 'other-user', app_metadata: { tenant_id: CHANNEL.tenant_id } }, error: null }),
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
    });
    expect(sameTenant.ok).toBe(true);

    const outsider = await authorizeProducerForChannel(req, 'tenant-zero', {
      getProducerUser: async () => ({ user: { id: 'other-user', app_metadata: { tenant_id: 'other-tenant' } }, error: null }),
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
    });
    expect(outsider).toMatchObject({ ok: false, status: 403 });

    const forgedUserMeta = await authorizeProducerForChannel(req, 'tenant-zero', {
      getProducerUser: async () => ({
        user: { id: 'attacker-user', user_metadata: { tenant_id: CHANNEL.tenant_id, tenant_ids: [CHANNEL.tenant_id] } },
        error: null,
      }),
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
    });
    expect(forgedUserMeta).toMatchObject({ ok: false, status: 403 });
  });

  it('returns 401 when producer is unauthenticated', async () => {
    const req = new Request('https://cast-stag.sunshade.icu/console/tenant-zero');
    const result = await authorizeProducerForChannel(req, 'tenant-zero', {
      getProducerUser: async () => ({ user: null, error: { message: 'missing session' } }),
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
    });
    expect(result).toMatchObject({ ok: false, status: 401 });
  });

  it('extracts invite token from query, header, and cookie in precedence order', () => {
    expect(extractInviteToken(new Request('https://cast-stag.sunshade.icu/console/a?invite=qtoken'))).toBe('qtoken');
    expect(
      extractInviteToken(new Request('https://cast-stag.sunshade.icu/console/a', { headers: { 'x-cast-invite-token': 'htoken' } })),
    ).toBe('htoken');
    expect(
      extractInviteToken(new Request('https://cast-stag.sunshade.icu/console/a', { headers: { cookie: 'foo=bar; cast_guest_invite=ctoken' } })),
    ).toBe('ctoken');
    const scopedName = getGuestInviteCookieName('tenant-zero');
    expect(
      extractInviteToken(
        new Request('https://cast-stag.sunshade.icu/api/channels/tenant-zero/overlay', {
          headers: { cookie: `${scopedName}=scoped_token_123` },
        }),
        'tenant-zero',
      ),
    ).toBe('scoped_token_123');
    expect(
      extractInviteToken(
        new Request('https://cast-stag.sunshade.icu/api/channels/other-channel/overlay', {
          headers: { cookie: `${scopedName}=scoped_token_123` },
        }),
        'other-channel',
      ),
    ).toBeNull();
  });

  it('authorizes server-mediated overlay/console reads for guest cookie, OBS token, and producer', async () => {
    const hash = await hashInviteToken(VALID_TOKEN);
    const scopedName = getGuestInviteCookieName('tenant-zero');
    const guestRead = await authorizeOverlayOrConsoleRead(
      new Request('https://cast-stag.sunshade.icu/api/channels/tenant-zero/overlay/stream', {
        headers: { cookie: `${scopedName}=${VALID_TOKEN}` },
      }),
      'tenant-zero',
      {
        now: NOW,
        getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
        getGuestByHash: async () => ({
          data: {
            id: '44444444-4444-4444-8444-444444444444',
            channel_id: CHANNEL.id,
            invite_token_hash: hash,
            expires_at: FUTURE,
            revoked_at: null,
            permissions: ['overlay_control'],
          },
          error: null,
        }),
      },
    );
    expect(guestRead).toMatchObject({ ok: true, mode: 'guest' });

    const secret = 'overlay_hmac_test_secret_value';
    const token = await deriveOverlaySessionToken('tenant-zero', 'sess-99', secret);
    const obsRead = await authorizeOverlayOrConsoleRead(
      new Request(`https://cast-stag.sunshade.icu/api/channels/tenant-zero/overlay/stream?mode=overlay&session=sess-99&token=${token}`),
      'tenant-zero',
      { overlayTokenSecret: secret },
    );
    expect(obsRead).toEqual({ ok: true, mode: 'overlay_readonly', channelSlug: 'tenant-zero', sessionId: 'sess-99' });

    const obsBad = await authorizeOverlayOrConsoleRead(
      new Request('https://cast-stag.sunshade.icu/api/channels/tenant-zero/overlay/stream?mode=overlay&session=sess-99&token=bad'),
      'tenant-zero',
      { overlayTokenSecret: secret },
    );
    expect(obsBad).toMatchObject({ ok: false, status: 401 });
  });

  it('validates guest invite tokens and rejects expired, revoked, mismatched, and under-privileged invites', async () => {
    const hash = await hashInviteToken(VALID_TOKEN);
    const makeRow = (overrides: Partial<GuestCasterAuthRow> = {}): GuestCasterAuthRow => ({
      id: '44444444-4444-4444-8444-444444444444',
      channel_id: CHANNEL.id,
      invite_token_hash: hash,
      expires_at: FUTURE,
      revoked_at: null,
      permissions: ['overlay_control'],
      ...overrides,
    });
    const req = new Request(`https://cast-stag.sunshade.icu/console/tenant-zero?invite=${VALID_TOKEN}`);

    const valid = await authorizeGuestCasterForChannel(req, 'tenant-zero', 'overlay_control', {
      now: NOW,
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
      getGuestByHash: async () => ({ data: makeRow(), error: null }),
    });
    expect(valid).toMatchObject({ ok: true, mode: 'guest', permissions: ['overlay_control'] });

    const forbidden = await authorizeGuestCasterForChannel(req, 'tenant-zero', 'clip_create', {
      now: NOW,
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
      getGuestByHash: async () => ({ data: makeRow(), error: null }),
    });
    expect(forbidden).toMatchObject({ ok: false, status: 403, reason: 'missing_permission' });

    const expired = await authorizeGuestCasterForChannel(req, 'tenant-zero', undefined, {
      now: NOW,
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
      getGuestByHash: async () => ({ data: makeRow({ expires_at: PAST }), error: null }),
    });
    expect(expired).toMatchObject({ ok: false, status: 401, reason: 'expired' });

    const revoked = await authorizeGuestCasterForChannel(req, 'tenant-zero', undefined, {
      now: NOW,
      getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
      getGuestByHash: async () => ({ data: makeRow({ revoked_at: PAST }), error: null }),
    });
    expect(revoked).toMatchObject({ ok: false, status: 401, reason: 'revoked' });

    const badToken = await authorizeConsoleAccess(
      new Request('https://cast-stag.sunshade.icu/console/tenant-zero?invite=wrong_token_value_123'),
      'tenant-zero',
      undefined,
      {
        now: NOW,
        getProducerUser: async () => ({ user: { id: CHANNEL.owner_user_id! }, error: null }),
        getChannelBySlug: async () => ({ data: CHANNEL, error: null }),
        getGuestByHash: async () => ({ data: null, error: null }),
      },
    );
    expect(badToken).toMatchObject({ ok: false, status: 401, reason: 'hash_mismatch' });
  });

  it('enforces read-only OBS overlay access and HMAC session token verification', async () => {
    const secret = 'overlay_hmac_test_secret_value';
    const sessionId = 'sess-001';
    const token = await deriveOverlaySessionToken('tenant-zero', sessionId, secret);

    const okGet = await authorizeOverlayReadOnly(
      new Request(`https://cast-stag.sunshade.icu/overlay/tenant-zero?session=${sessionId}&token=${token}`),
      'tenant-zero',
      secret,
    );
    expect(okGet).toEqual({ ok: true, mode: 'overlay_readonly', channelSlug: 'tenant-zero', sessionId });

    const writeAttempt = await authorizeOverlayReadOnly(
      new Request(`https://cast-stag.sunshade.icu/overlay/tenant-zero?session=${sessionId}&token=${token}`, { method: 'POST' }),
      'tenant-zero',
      secret,
    );
    expect(writeAttempt).toMatchObject({ ok: false, status: 403 });

    const invalidToken = await authorizeOverlayReadOnly(
      new Request(`https://cast-stag.sunshade.icu/overlay/tenant-zero?session=${sessionId}&token=deadbeef`),
      'tenant-zero',
      secret,
    );
    expect(invalidToken).toMatchObject({ ok: false, status: 401 });

    const missingToken = await authorizeOverlayReadOnly(
      new Request(`https://cast-stag.sunshade.icu/overlay/tenant-zero?session=${sessionId}`),
      'tenant-zero',
      secret,
    );
    expect(missingToken).toMatchObject({ ok: false, status: 401 });
  });
});
