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
  is_public: z.boolean().default(true),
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
  replayPayloadBase64: z.string().min(1).optional(),
  sessionId: uuidSchema.nullish(),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type ClipRegistrationRequest = z.infer<typeof clipRegistrationRequestSchema>;

export const lowerThirdSchema = z.object({
  visible: z.boolean().default(false),
  headline: z.string().max(120).default(''),
  subline: z.string().max(180).default(''),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#38bdf8'),
});
export type LowerThirdState = z.infer<typeof lowerThirdSchema>;

export const tickerItemSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(160),
  tag: z.string().max(32).optional(),
});
export type TickerItem = z.infer<typeof tickerItemSchema>;

export const scoreboardSchema = z.object({
  matchId: z.string().min(1).max(80).optional(),
  round: z.number().int().min(0).optional(),
  homeLabel: z.string().min(1).max(40).default('Home'),
  awayLabel: z.string().min(1).max(40).default('Guest'),
  homeScore: z.number().finite().default(0),
  awayScore: z.number().finite().default(0),
  hint: z.string().max(80).optional(),
});
export type ScoreboardState = z.infer<typeof scoreboardSchema>;

export const dramaEvaluatorSchema = z.object({
  rating: z.enum(['low', 'medium', 'high', 'critical']),
  reason: z.string().min(1).max(240),
  crowdImpulse: z.number().min(0).max(100),
  recommendedStinger: z.string().max(80).optional(),
});
export type DramaEvaluatorEvent = z.infer<typeof dramaEvaluatorSchema>;

export const guestInviteCreateRequestSchema = z.object({
  displayName: z.string().min(1).max(120),
  email: z.string().email().nullish(),
  expiresInMinutes: z.number().int().min(5).max(7 * 24 * 60).default(240),
  permissions: z.array(z.enum(['overlay_control', 'clip_create', 'presence_control'])).min(1).default(['overlay_control']),
});
export type GuestInviteCreateRequest = z.infer<typeof guestInviteCreateRequestSchema>;

export interface NormalizedOverlayView {
  appId: string;
  revision: number;
  updatedAt: string;
  focusMatchId: string | null;
  scoreboard: ScoreboardState | null;
  lowerThird: LowerThirdState | null;
  ticker: TickerItem[];
  drama: DramaEvaluatorEvent | null;
  rawPayload: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Game-agnostic router converting any `broadcast.sessions.overlay_state` payload
 * into a uniform broadcast view model keyed by `app_id`.
 */
export function routeOverlayStateByAppId(state: OverlayState): NormalizedOverlayView {
  const payload = state.payload;
  const lowerThirdParsed = lowerThirdSchema.safeParse(payload.lowerThird);
  const tickerRaw = Array.isArray(payload.ticker) ? payload.ticker : [];
  const ticker: TickerItem[] = [];
  for (const item of tickerRaw) {
    const parsed = tickerItemSchema.safeParse(item);
    if (parsed.success) ticker.push(parsed.data);
  }

  let scoreboard: ScoreboardState | null = null;
  let focusMatchId: string | null = typeof payload.activeMatchId === 'string' ? payload.activeMatchId : null;
  let drama: DramaEvaluatorEvent | null = null;

  if (state.app_id === 'dart-up') {
    const match = asRecord(payload.match);
    const score = asRecord(match?.score);
    if (match) {
      if (typeof match.id === 'string') focusMatchId = match.id;
      const sb: ScoreboardState = {
        homeLabel: 'Creator',
        awayLabel: 'Guest',
        homeScore: typeof score?.creator === 'number' ? score.creator : 0,
        awayScore: typeof score?.guest === 'number' ? score.guest : 0,
      };
      if (typeof match.id === 'string') sb.matchId = match.id;
      if (typeof match.round === 'number') sb.round = match.round;
      if (typeof match.checkoutHint === 'string') sb.hint = match.checkoutHint;
      scoreboard = sb;
    }
    const dramaParsed = dramaEvaluatorSchema.safeParse(payload.drama);
    if (dramaParsed.success) drama = dramaParsed.data;
  } else {
    const sbParsed = scoreboardSchema.safeParse(payload.scoreboard);
    if (sbParsed.success) {
      scoreboard = sbParsed.data;
      if (!focusMatchId && sbParsed.data.matchId) focusMatchId = sbParsed.data.matchId;
    }
    const dramaParsed = dramaEvaluatorSchema.safeParse(payload.drama);
    if (dramaParsed.success) drama = dramaParsed.data;
  }

  return {
    appId: state.app_id,
    revision: state.revision,
    updatedAt: state.updated_at,
    focusMatchId,
    scoreboard,
    lowerThird: lowerThirdParsed.success ? lowerThirdParsed.data : null,
    ticker,
    drama,
    rawPayload: payload,
  };
}
