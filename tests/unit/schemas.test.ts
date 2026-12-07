import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  broadcastChannelSchema,
  broadcastClipSchema,
  broadcastSessionSchema,
  createDefaultPresenceTrack,
  creatorPresenceTrackSchema,
  guestCasterSchema,
  overlayStateSchema,
  telemetryPacketSchema,
} from '@digitalcanopy/cast-core';

const NOW = '2026-12-07T20:30:00.000Z';
const UUID = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';

describe('broadcast schema contracts', () => {
  it('validates a realistic game-agnostic Dart Up overlay_state payload', () => {
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/sample-overlay-state.json', import.meta.url), 'utf8'));
    const parsed = overlayStateSchema.parse(fixture);
    expect(parsed.app_id).toBe('dart-up');
    expect(parsed.revision).toBe(42);
    expect(parsed.payload.evaluator).toBe('drama');
    expect(parsed.presence?.mode).toBe('webrtc_pip');
  });

  it('validates broadcast.channels, sessions, guest_casters, and clips contracts', () => {
    const channel = broadcastChannelSchema.parse({
      id: UUID,
      tenant_id: UUID_2,
      owner_user_id: null,
      slug: 'tenant-zero',
      display_name: 'Tenant Zero',
      status: 'live',
      twitch_channel: 'tenantzero',
      stream_key_vault_path: 'secret/data/broadcast/tenant-zero/twitch',
      overlay_state: {},
      created_at: NOW,
      updated_at: NOW,
    });
    expect(channel.status).toBe('live');

    expect(broadcastSessionSchema.parse({
      id: UUID,
      channel_id: UUID_2,
      status: 'live',
      started_at: NOW,
      ended_at: null,
      viewer_count: 12,
      telemetry: {},
      created_at: NOW,
      updated_at: NOW,
    }).viewer_count).toBe(12);

    expect(guestCasterSchema.parse({
      id: UUID,
      channel_id: UUID_2,
      display_name: 'Guest Caster',
      email: null,
      invite_token_hash: 'a'.repeat(64),
      expires_at: '2026-12-08T20:30:00.000Z',
      revoked_at: null,
      permissions: ['overlay_control'],
      created_by_user_id: null,
      created_at: NOW,
      updated_at: NOW,
    }).permissions).toEqual(['overlay_control']);

    expect(broadcastClipSchema.parse({
      id: UUID,
      channel_id: UUID_2,
      session_id: null,
      created_by_user_id: null,
      title: 'Checkout clip',
      duration_ms: 12_000,
      replay_key: 'clips/checkout.scrp',
      replay_url: null,
      metadata: {},
      created_at: NOW,
    }).duration_ms).toBe(12_000);
  });

  it('accepts multiple game app ids and rejects malformed app ids', () => {
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/sample-overlay-state.json', import.meta.url), 'utf8'));
    for (const appId of ['dart-up', 'puk-huk', 'wsw']) {
      expect(overlayStateSchema.parse({ ...fixture, app_id: appId }).app_id).toBe(appId);
    }
    expect(overlayStateSchema.safeParse({ ...fixture, app_id: 'Dart Up!' }).success).toBe(false);
  });

  it('preserves the V1 WebRTC default and V2 avatar rig seam', () => {
    const v1 = createDefaultPresenceTrack({ trackId: 'track', channelId: UUID, peerConnectionId: 'peer' });
    expect(v1.mode).toBe('webrtc_pip');
    expect(v1.compositingSlot).toBe('bottom-right');

    const v2 = creatorPresenceTrackSchema.parse({
      mode: 'avatar_rig',
      trackId: 'track-v2',
      channelId: UUID,
      rigAssetId: 'rig_caster_v2',
    });
    expect(v2.mode).toBe('avatar_rig');
    expect(v2.animationState).toBe('idle');
  });

  it('validates telemetry packets for replayable broadcast events', () => {
    const packet = telemetryPacketSchema.parse({
      channel_id: UUID,
      session_id: UUID_2,
      sequence: 7,
      timestamp: NOW,
      kind: 'game_event',
      payload: { app_id: 'dart-up', event: 'checkout' },
    });
    expect(packet.kind).toBe('game_event');
  });
});
