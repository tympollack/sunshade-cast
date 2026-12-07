import { z } from 'zod';

export const creatorPresenceModeSchema = z.enum(['webrtc_pip', 'avatar_rig']);
export type CreatorPresenceMode = z.infer<typeof creatorPresenceModeSchema>;

const presenceBaseSchema = z.object({
  trackId: z.string().min(1),
  channelId: z.string().uuid(),
  enabled: z.boolean().default(true),
  zIndex: z.number().int().min(0).max(100).default(20),
});

export const webRtcPipPresenceSchema = presenceBaseSchema.extend({
  mode: z.literal('webrtc_pip'),
  peerConnectionId: z.string().min(1),
  compositingSlot: z.enum(['top-left', 'top-right', 'bottom-left', 'bottom-right']).default('bottom-right'),
  widthPercent: z.number().min(1).max(100).default(22),
});

export const avatarRigPresenceSchema = presenceBaseSchema.extend({
  mode: z.literal('avatar_rig'),
  rigAssetId: z.string().min(1),
  animationState: z.enum(['idle', 'speaking', 'reacting', 'celebrating']).default('idle'),
  renderScale: z.number().positive().max(4).default(1),
});

export const creatorPresenceTrackSchema = z.discriminatedUnion('mode', [webRtcPipPresenceSchema, avatarRigPresenceSchema]);
export type WebRtcPipPresenceTrack = z.infer<typeof webRtcPipPresenceSchema>;
export type AvatarRigPresenceTrack = z.infer<typeof avatarRigPresenceSchema>;
export type CreatorPresenceTrack = z.infer<typeof creatorPresenceTrackSchema>;

export const V1_CREATOR_PRESENCE_MODE = 'webrtc_pip' as const;

export function createDefaultPresenceTrack(input: { trackId: string; channelId: string; peerConnectionId: string }): CreatorPresenceTrack {
  return webRtcPipPresenceSchema.parse({ ...input, mode: V1_CREATOR_PRESENCE_MODE });
}
