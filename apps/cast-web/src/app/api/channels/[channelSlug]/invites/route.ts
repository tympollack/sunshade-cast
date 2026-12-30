import { NextResponse } from 'next/server';
import { guestInviteCreateRequestSchema, hashInviteToken } from '@digitalcanopy/cast-core';
import { authorizeProducerForChannel } from '../../../../../lib/authGuard';
import { createServiceRoleClient } from '../../../../../lib/supabase';

interface RouteContext {
  params: Promise<{ channelSlug: string }>;
}

function generateInviteToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function GET(request: Request, context: RouteContext) {
  const { channelSlug } = await context.params;
  try {
    const auth = await authorizeProducerForChannel(request, channelSlug);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .schema('broadcast')
      .from('guest_casters')
      .select('id,display_name,email,expires_at,revoked_at,permissions,created_at')
      .eq('channel_id', auth.channelId)
      .order('created_at', { ascending: false });

    if (error) {
      return NextResponse.json({ error: 'Unable to load guest caster invites.' }, { status: 500 });
    }

    return NextResponse.json({ invites: data ?? [] }, { status: 200 });
  } catch {
    return NextResponse.json({ error: 'Invite service is not configured.' }, { status: 503 });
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

  const parsed = guestInviteCreateRequestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid guest invite request.', details: parsed.error.flatten().fieldErrors }, { status: 400 });
  }

  try {
    const auth = await authorizeProducerForChannel(request, channelSlug);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const plaintextToken = generateInviteToken();
    const tokenHash = await hashInviteToken(plaintextToken);
    const expiresAt = new Date(Date.now() + parsed.data.expiresInMinutes * 60_000).toISOString();

    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .schema('broadcast')
      .from('guest_casters')
      .insert({
        channel_id: auth.channelId,
        display_name: parsed.data.displayName,
        email: parsed.data.email ?? null,
        invite_token_hash: tokenHash,
        expires_at: expiresAt,
        revoked_at: null,
        permissions: parsed.data.permissions,
        created_by_user_id: auth.userId,
      })
      .select('id,display_name,email,expires_at,revoked_at,permissions,created_at')
      .single();

    if (error || !data) {
      return NextResponse.json({ error: 'Unable to create guest caster invite.' }, { status: 500 });
    }

    const inviteUrl = new URL(`/console/${encodeURIComponent(channelSlug)}`, request.url);
    inviteUrl.searchParams.set('invite', plaintextToken);

    return NextResponse.json({ invite: data, inviteUrl: inviteUrl.toString() }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invite service is not configured.' }, { status: 503 });
  }
}
