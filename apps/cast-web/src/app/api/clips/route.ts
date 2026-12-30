/**
 * Registers a broadcast clip and mints a SunShade Links shortlink for the replay page.
 */
import { NextResponse } from 'next/server';
import { clipRegistrationRequestSchema } from '@digitalcanopy/cast-core';
import { authorizeConsoleAccess } from '../../../lib/authGuard';
import { mintCastClipShortlink } from '../../../lib/linksClient';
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
        metadata: parsed.data.metadata,
      })
      .select('id,title,replay_key,created_at')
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
