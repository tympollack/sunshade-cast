import { NextResponse } from 'next/server';
import { authorizeProducerForChannel } from '../../../../../../lib/authGuard';
import { createServiceRoleClient } from '../../../../../../lib/supabase';

interface RouteContext {
  params: Promise<{ channelSlug: string; inviteId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const { channelSlug, inviteId } = await context.params;
  try {
    const auth = await authorizeProducerForChannel(request, channelSlug);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .schema('broadcast')
      .from('guest_casters')
      .update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', inviteId)
      .eq('channel_id', auth.channelId)
      .select('id,revoked_at')
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: 'Unable to revoke guest caster invite.' }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: 'Guest caster invite not found.' }, { status: 404 });
    }

    return NextResponse.json({ invite: data }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'Invite service is not configured.' }, { status: 503 });
  }
}
