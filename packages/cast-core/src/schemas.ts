import { z } from 'zod';
import { creatorPresenceTrackSchema } from './presence.js';

export const isoTimestampSchema = z.string().datetime({ offset: true });
export const uuidSchema = z.string().uuid();

export const broadcastChannelStatusSchema = z.enum(['offline', 'starting', 'live', 'degraded', 'error', 'archived']);
export const broadcastChannelSchema = z.object({
  id: uuidSchema,
  tenant_id: uuidSchema,
  owner_user_id: uuidSchema.nullable(),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/),
  display_name: z.string().min(1).max(120),
  status: broadcastChannelStatusSchema,
  twitch_channel: z.string().min(1).max(120).nullable(),
  stream_key_vault_path: z.string().min(1).nullable(),
  overlay_state: z.record(z.string(), z.unknown()).default({}),
  created_at: isoTimestampSchema,
  updated_at: isoTimestampSchema,
});
export type BroadcastChannel = z.infer<typeof broadcastChannelSchema>;

export const broadcastSessionStatusSchema = z.enum(['starting', 'live', 'ended', 'error']);
export const broadcastSessionSchema = z.object({
  id: uuidSchema,
  channel_id: uuidSchema,
  status: broadcastSessionStatusSchema,
  started_at: isoTimestampSchema,
  ended_at: isoTimestampSchema.nullable(),
  viewer_count: z.number().int().min(0).default(0),
  telemetry: z.record(z.string(), z.unknown()).default({}),
  created_at: isoTimestampSchema,
  updated_at: isoTimestampSchema,
});
export type BroadcastSession = z.infer<typeof broadcastSessionSchema>;

export const guestCasterSchema = z.object({
  id: uuidSchema,
  channel_id: uuidSchema,
  display_name: z.string().min(1).max(120),
  email: z.string().email().nullable(),
  invite_token_hash: z.string().regex(/^[a-f0-9]{64}$/i),
  expires_at: isoTimestampSchema,
  revoked_at: isoTimestampSchema.nullable(),
  permissions: z.array(z.enum(['overlay_control', 'clip_create', 'presence_control'])).default([]),
  created_by_user_id: uuidSchema.nullable(),
  created_at: isoTimestampSchema,
  updated_at: isoTimestampSchema,
});
export type GuestCaster = z.infer<typeof guestCasterSchema>;

export const broadcastClipSchema = z.object({
  id: uuidSchema,
  channel_id: uuidSchema,
  session_id: uuidSchema.nullable(),
  created_by_user_id: uuidSchema.nullable(),
  title: z.string().min(1).max(160),
  duration_ms: z.number().int().positive().max(10 * 60 * 1000),
  replay_key: z.string().min(1),
  replay_url: z.string().url().nullable(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  created_at: isoTimestampSchema,
});
export type BroadcastClip = z.infer<typeof broadcastClipSchema>;

export const overlayStateSchema = z.object({
  app_id: z.string().min(1).max(80).regex(/^[a-z0-9][a-z0-9-]*$/),
  revision: z.number().int().min(0),
  updated_at: isoTimestampSchema,
  payload: z.record(z.string(), z.unknown()),
  presence: creatorPresenceTrackSchema.nullable().default(null),
});
export type OverlayState = z.infer<typeof overlayStateSchema>;

export const telemetryPacketSchema = z.object({
  channel_id: uuidSchema,
  session_id: uuidSchema.nullable(),
  sequence: z.number().int().min(0),
  timestamp: isoTimestampSchema,
  kind: z.enum(['overlay_state', 'presence', 'clip_marker', 'game_event']),
  payload: z.record(z.string(), z.unknown()),
});
export type TelemetryPacket = z.infer<typeof telemetryPacketSchema>;

export const liveChannelViewSchema = broadcastChannelSchema.extend({
  active_session_id: uuidSchema.nullable(),
  active_viewer_count: z.number().int().min(0).nullable(),
});
export type LiveChannelView = z.infer<typeof liveChannelViewSchema>;

export const clipRegistrationRequestSchema = z.object({
  channelSlug: z.string().min(2).max(80),
  title: z.string().min(1).max(160),
  durationMs: z.number().int().positive().max(10 * 60 * 1000),
  replayKey: z.string().min(1),
  sessionId: uuidSchema.nullish(),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type ClipRegistrationRequest = z.infer<typeof clipRegistrationRequestSchema>;
