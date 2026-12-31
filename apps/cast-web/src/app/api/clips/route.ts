/**
 * Registers a broadcast clip, uploads any provided SCRP replay buffer to R2,
 * and mints a SunShade Links shortlink for the replay page.
 */
import { NextResponse } from 'next/server';
import { clipRegistrationRequestSchema } from '@digitalcanopy/cast-core';
import { authorizeConsoleAccess } from '../../../lib/authGuard';
import { mintCastClipShortlink } from '../../../lib/linksClient';
import { isR2UploadConfigured, isValidScrpBuffer, uploadReplayToR2 } from '../../../lib/r2ReplayUpload';
import { createServiceRoleClient } from '../../../lib/supabase';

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
      .select('id,title,replay_key,replay_url,created_at')
      .single();

    if (clipError) {
      return NextResponse.json({ error: 'Unable to register broadcast clip.' }, { status: 500 });
    }

    let shortlink: unknown = null;
    let shortlinkWarning: string | null = null;
    try {
      const destinationUrl = new URL(`/replay/${clip.id}`, request.url).toString();
      shortlink = await mintCastClipShortlink({ clipId: clip.id, destinationUrl, title: clip.title });
    } catch {
      shortlinkWarning = 'Clip registered, but shortlink minting is unavailable.';
    }

    return NextResponse.json({ clip, shortlink, shortlinkWarning }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Clip registration is not configured.' }, { status: 503 });
  }
}
