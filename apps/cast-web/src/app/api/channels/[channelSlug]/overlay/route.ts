import { NextResponse } from 'next/server';
import { overlayStateSchema } from '@digitalcanopy/cast-core';
import { authorizeConsoleAccess, authorizeOverlayOrConsoleRead } from '../../../../../lib/authGuard';
import { mergeSessionTelemetryOverlay } from '../../../../../lib/overlayEditor';
import { publishOverlayUpdate } from '../../../../../lib/overlayEventBus';
import { createServiceRoleClient } from '../../../../../lib/supabase';

interface RouteContext {
  params: Promise<{ channelSlug: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const { channelSlug } = await context.params;
  try {
    const auth = await authorizeOverlayOrConsoleRead(request, channelSlug);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const supabase = createServiceRoleClient();
    const { data: channel, error } = await supabase
      .schema('broadcast')
      .from('channels')
      .select('id,slug,overlay_state,updated_at')
      .eq('slug', channelSlug)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: 'Unable to load channel overlay state.' }, { status: 500 });
    }
    if (!channel) {
      return NextResponse.json({ error: 'Broadcast channel not found.' }, { status: 404 });
    }

    return NextResponse.json(
      {
        channelId: channel.id,
        slug: channel.slug,
        overlayState: channel.overlay_state ?? null,
        updatedAt: channel.updated_at,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
      },
    );
  } catch {
    return NextResponse.json({ error: 'Overlay read service is not configured.' }, { status: 503 });
  }
}

export async function POST(request: Request, context: RouteContext) {
  const { channelSlug } = await context.params;
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const parsed = overlayStateSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid overlay state payload.', details: parsed.error.flatten().fieldErrors }, { status: 400 });
  }

  try {
    const auth = await authorizeConsoleAccess(request, channelSlug, 'overlay_control');
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const supabase = createServiceRoleClient();
    const { data: updatedChannel, error: channelError } = await supabase
      .schema('broadcast')
      .from('channels')
      .update({ overlay_state: parsed.data, updated_at: parsed.data.updated_at })
      .eq('id', auth.channelId)
      .select('id,slug,overlay_state,updated_at')
      .single();

    if (channelError) {
      return NextResponse.json({ error: 'Unable to update channel overlay state.' }, { status: 500 });
    }

    const { data: liveSessions, error: sessionsLoadError } = await supabase
      .schema('broadcast')
      .from('sessions')
      .select('id,telemetry')
      .eq('channel_id', auth.channelId)
      .eq('status', 'live');

    if (sessionsLoadError) {
      return NextResponse.json({ error: 'Channel overlay saved, but active session telemetry lookup failed.' }, { status: 502 });
    }

    for (const session of (liveSessions ?? []) as Array<{ id: string; telemetry: unknown }>) {
      const mergedTelemetry = mergeSessionTelemetryOverlay(session.telemetry, parsed.data);
      const { error: sessionUpdateError } = await supabase
        .schema('broadcast')
        .from('sessions')
        .update({ telemetry: mergedTelemetry, updated_at: parsed.data.updated_at })
        .eq('id', session.id);

      if (sessionUpdateError) {
        return NextResponse.json({ error: 'Channel overlay saved, but active session telemetry sync failed.' }, { status: 502 });
      }
    }

    publishOverlayUpdate(channelSlug, parsed.data);
    return NextResponse.json({ channel: updatedChannel, overlayState: parsed.data }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'Overlay update service is not configured.' }, { status: 503 });
  }
}
