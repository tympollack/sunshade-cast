/**
 * Registers a broadcast clip, uploads any provided SCRP replay buffer to R2,
 * and mints a SunShade Links shortlink for the replay page.
 */
import { NextResponse } from 'next/server';
import { clipRegistrationRequestSchema, createLogger } from '@digitalcanopy/cast-core';
import { authorizeConsoleAccess } from '../../../lib/authGuard';
import { mintCastClipShortlink } from '../../../lib/linksClient';
import { isR2UploadConfigured, isValidScrpBuffer, uploadReplayToR2 } from '../../../lib/r2ReplayUpload';
import { createServiceRoleClient } from '../../../lib/supabase';

const logger = createLogger({ service: 'sunshade-cast-web' });

function resolveClipDestinationUrl(clipId: string, requestUrl: string): string {
  const canonicalBase = process.env.NEXT_PUBLIC_CAST_URL?.trim();
  if (canonicalBase) {
    return `${canonicalBase.replace(/\/+$/, '')}/replay/${encodeURIComponent(clipId)}`;
  }
  return new URL(`/replay/${encodeURIComponent(clipId)}`, requestUrl).toString();
}

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = clipRegistrationRequestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid clip registration payload.', details: parsed.error.flatten().fieldErrors }, { status: 400 });
  }

  try {
    const auth = await authorizeConsoleAccess(request, parsed.data.channelSlug, 'clip_create');
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    let uploadedReplayUrl: string | null = null;
    if (parsed.data.replayPayloadBase64) {
      let payloadBytes: Uint8Array;
      try {
        payloadBytes = Uint8Array.from(Buffer.from(parsed.data.replayPayloadBase64, 'base64'));
      } catch {
        return NextResponse.json({ error: 'Replay payload must be valid base64.' }, { status: 400 });
      }
      if (!isValidScrpBuffer(payloadBytes)) {
        return NextResponse.json({ error: 'Replay payload must be a valid SCRP v1 binary.' }, { status: 400 });
      }
      if (!isR2UploadConfigured()) {
        return NextResponse.json({ error: 'R2 replay upload is not configured.' }, { status: 503 });
      }
      try {
        const uploaded = await uploadReplayToR2(parsed.data.replayKey, payloadBytes);
        uploadedReplayUrl = uploaded.replayUrl;
      } catch {
        return NextResponse.json({ error: 'Unable to upload replay payload to R2.' }, { status: 502 });
      }
    }

    const supabase = createServiceRoleClient();
    const { data: channel, error: channelError } = await supabase
      .schema('broadcast')
      .from('channels')
      .select('id,slug')
      .eq('slug', parsed.data.channelSlug)
      .maybeSingle();

    if (channelError) {
      return NextResponse.json({ error: 'Unable to load broadcast channel.' }, { status: 500 });
    }
    if (!channel) {
      return NextResponse.json({ error: 'Broadcast channel not found.' }, { status: 404 });
    }

    const { data: clip, error: clipError } = await supabase
      .schema('broadcast')
      .from('clips')
      .insert({
        channel_id: channel.id,
        session_id: parsed.data.sessionId ?? null,
        title: parsed.data.title,
        duration_ms: parsed.data.durationMs,
        replay_key: parsed.data.replayKey,
        ...(uploadedReplayUrl ? { replay_url: uploadedReplayUrl } : {}),
        metadata: parsed.data.metadata,
      })
      .select('id,title,replay_key,replay_url,metadata,created_at')
      .single();

    if (clipError || !clip) {
      logger.error('failed to register broadcast clip', { channelSlug: parsed.data.channelSlug, error: clipError });
      return NextResponse.json({ error: 'Unable to register broadcast clip.' }, { status: 500 });
    }

    let persistedClip = clip;
    let shortlink: unknown = null;
    let shortlinkWarning: string | null = null;
    try {
      const destinationUrl = resolveClipDestinationUrl(clip.id, request.url);
      const minted = await mintCastClipShortlink({ clipId: clip.id, destinationUrl, title: clip.title });
      shortlink = minted;

      const baseMetadata =
        clip.metadata && typeof clip.metadata === 'object' && !Array.isArray(clip.metadata)
          ? (clip.metadata as Record<string, unknown>)
          : parsed.data.metadata;
      const nextMetadata: Record<string, unknown> = {
        ...baseMetadata,
        shortlink: {
          id: minted.id,
          slug: minted.slug,
          url: minted.short_url,
          destination_url: minted.destination_url,
          channel_tag: minted.channel_tag,
        },
      };

      const { data: updatedClip, error: updateError } = await supabase
        .schema('broadcast')
        .from('clips')
        .update({ metadata: nextMetadata })
        .eq('id', clip.id)
        .select('id,title,replay_key,replay_url,metadata,created_at')
        .single();

      if (updateError || !updatedClip) {
        logger.warn('failed to persist minted shortlink metadata on clip', { clipId: clip.id, error: updateError });
        shortlinkWarning = 'Clip registered and shortlink minted, but persisting shortlink metadata failed.';
      } else {
        persistedClip = updatedClip;
      }
    } catch (error) {
      logger.warn('clip shortlink minting unavailable', { clipId: clip.id, error });
      shortlinkWarning = 'Clip registered, but shortlink minting is unavailable.';
    }

    return NextResponse.json({ clip: persistedClip, shortlink, shortlinkWarning }, { status: 201 });
  } catch (error) {
    logger.error('clip registration request failed', { channelSlug: parsed.data.channelSlug, error });
    return NextResponse.json({ error: 'Clip registration is not configured.' }, { status: 503 });
  }
}
