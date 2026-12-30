import { NextResponse } from 'next/server';
import { overlayStateSchema } from '@digitalcanopy/cast-core';
import { authorizeConsoleAccess } from '../../../../../lib/authGuard';
import { createServiceRoleClient } from '../../../../../lib/supabase';

interface RouteContext {
  params: Promise<{ channelSlug: string }>;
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

    const { error: sessionError } = await supabase
      .schema('broadcast')
      .from('sessions')
      .update({
        telemetry: { overlay_state: parsed.data },
        updated_at: parsed.data.updated_at,
      })
      .eq('channel_id', auth.channelId)
      .eq('status', 'live');

    if (sessionError) {
      return NextResponse.json({ error: 'Channel overlay saved, but active session telemetry sync failed.' }, { status: 502 });
    }

    return NextResponse.json({ channel: updatedChannel, overlayState: parsed.data }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'Overlay update service is not configured.' }, { status: 503 });
  }
}
