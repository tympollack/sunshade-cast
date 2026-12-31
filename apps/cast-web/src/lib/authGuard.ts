import { createServerClient, type SetAllCookies } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import {
  hashInviteToken,
  verifyInviteToken,
  type InviteTokenEvaluation,
  type InviteTokenFailure,
  type InviteTokenState,
} from '@digitalcanopy/cast-core/security/inviteToken';
import { verifyOverlaySessionToken } from '@digitalcanopy/cast-core/security/overlayToken';
import { getSharedCookieOptions } from './supabaseBrowser';

export const GUEST_INVITE_COOKIE = 'cast_guest_invite';
export const GUEST_INVITE_HEADER = 'x-cast-invite-token';
export const OVERLAY_TOKEN_HEADER = 'x-overlay-token';

export function getGuestInviteCookieName(channelSlug: string): string {
  return `${GUEST_INVITE_COOKIE}_${channelSlug.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

export type GuestPermission = 'overlay_control' | 'clip_create' | 'presence_control';

export interface AuthUserLike {
  id: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

export interface ChannelAuthRow {
  id: string;
  slug: string;
  tenant_id: string;
  owner_user_id: string | null;
}

export interface GuestCasterAuthRow {
  id: string;
  channel_id: string;
  invite_token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  permissions: GuestPermission[];
}

export type ProducerAuthResult =
  | { ok: true; mode: 'producer'; userId: string; channelId: string; tenantId: string }
  | { ok: false; status: 401 | 403 | 404 | 500; error: string };

export type GuestAuthResult =
  | { ok: true; mode: 'guest'; guestCasterId: string; channelId: string; permissions: GuestPermission[] }
  | { ok: false; status: 401 | 403 | 404 | 500; reason?: InviteTokenFailure | 'missing_token' | 'missing_permission'; error: string };

export type ConsoleAuthResult = ProducerAuthResult | GuestAuthResult;

export type OverlayAuthResult =
  | { ok: true; mode: 'overlay_readonly'; channelSlug: string; sessionId: string | null }
  | { ok: false; status: 401 | 403; error: string };

export type OverlayOrConsoleReadResult = ConsoleAuthResult | OverlayAuthResult;

export interface AuthGuardDeps {
  getProducerUser?: () => Promise<{ user: AuthUserLike | null; error: { message: string } | null }>;
  getChannelBySlug?: (slug: string) => Promise<{ data: ChannelAuthRow | null; error: { message: string } | null }>;
  getGuestByHash?: (channelId: string, tokenHash: string) => Promise<{ data: GuestCasterAuthRow | null; error: { message: string } | null }>;
  overlayTokenSecret?: string | undefined;
  now?: Date;
}

function requiredPublicSupabase(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url) throw new Error('NEXT_PUBLIC_SUPABASE_URL is required.');
  if (!anonKey) throw new Error('NEXT_PUBLIC_SUPABASE_ANON_KEY is required.');
  return { url, anonKey };
}

export function createProducerMiddlewareClient(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, anonKey } = requiredPublicSupabase();
  const supabase = createServerClient(url, anonKey, {
    cookieOptions: getSharedCookieOptions(request.nextUrl.hostname),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookieValues: Parameters<SetAllCookies>[0]) {
        cookieValues.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookieValues.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  return {
    supabase,
    getResponse: () => response,
  };
}

function readCookieValue(request: Request, name: string): string | null {
  if ('cookies' in request && typeof (request as NextRequest).cookies?.get === 'function') {
    return (request as NextRequest).cookies.get(name)?.value ?? null;
  }
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    if (trimmed.slice(0, eqIndex) === name) {
      return decodeURIComponent(trimmed.slice(eqIndex + 1));
    }
  }
  return null;
}

export function extractInviteToken(request: NextRequest | Request, channelSlug?: string): string | null {
  const url = 'nextUrl' in request ? request.nextUrl : new URL(request.url);
  const queryToken = url.searchParams.get('invite')?.trim();
  if (queryToken) return queryToken;
  const headerToken = request.headers.get(GUEST_INVITE_HEADER)?.trim();
  if (headerToken) return headerToken;
  if (channelSlug) {
    const scopedCookie = readCookieValue(request, getGuestInviteCookieName(channelSlug))?.trim();
    if (scopedCookie) return scopedCookie;
  }
  const legacyCookie = readCookieValue(request, GUEST_INVITE_COOKIE)?.trim();
  return legacyCookie || null;
}

/**
 * Only trust server-controlled `app_metadata` for tenant membership.
 * Never read `user_metadata`, which authenticated users can edit directly.
 */
function getUserTenantIds(user: AuthUserLike): string[] {
  const candidates: string[] = [];
  const source = user.app_metadata;
  if (!source) return candidates;
  const single = source.tenant_id;
  if (typeof single === 'string' && single.trim()) candidates.push(single.trim());
  const list = source.tenant_ids;
  if (Array.isArray(list)) {
    for (const entry of list) {
      if (typeof entry === 'string' && entry.trim()) candidates.push(entry.trim());
    }
  }
  return candidates;
}

async function resolveDefaultChannel(service: SupabaseClient, slug: string) {
  const { data, error } = await service
    .schema('broadcast')
    .from('channels')
    .select('id,slug,tenant_id,owner_user_id')
    .eq('slug', slug)
    .maybeSingle();
  return { data: (data as ChannelAuthRow | null) ?? null, error };
}

async function resolveDefaultGuestByHash(service: SupabaseClient, channelId: string, tokenHash: string) {
  const { data, error } = await service
    .schema('broadcast')
    .from('guest_casters')
    .select('id,channel_id,invite_token_hash,expires_at,revoked_at,permissions')
    .eq('channel_id', channelId)
    .eq('invite_token_hash', tokenHash)
    .maybeSingle();
  return { data: (data as GuestCasterAuthRow | null) ?? null, error };
}

async function getDefaultServiceClient(): Promise<SupabaseClient> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function getDefaultProducerUser(request: Request) {
  const cookieStore = request.headers.get('cookie') ?? '';
  const pairs = cookieStore
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const idx = part.indexOf('=');
      return { name: idx > 0 ? part.slice(0, idx) : part, value: idx > 0 ? decodeURIComponent(part.slice(idx + 1)) : '' };
    });
  const requestUrl = new URL(request.url);
  const { url, anonKey } = requiredPublicSupabase();
  const supabase = createServerClient(url, anonKey, {
    cookieOptions: getSharedCookieOptions(requestUrl.hostname),
    cookies: {
      getAll() {
        return pairs;
      },
      setAll() {
        // Read-only route guard check; cookie refresh happens in middleware.
      },
    },
  });
  const { data, error } = await supabase.auth.getUser();
  return {
    user: data.user ? (data.user as AuthUserLike) : null,
    error: error ? { message: error.message } : null,
  };
}

export async function authorizeProducerForChannel(
  request: NextRequest | Request,
  channelSlug: string,
  deps: AuthGuardDeps = {},
): Promise<ProducerAuthResult> {
  const getUser = deps.getProducerUser ?? (() => getDefaultProducerUser(request));
  const { user, error: userError } = await getUser();
  if (userError || !user) {
    return { ok: false, status: 401, error: 'Producer authentication required.' };
  }

  let getChannel = deps.getChannelBySlug;
  if (!getChannel) {
    const service = await getDefaultServiceClient();
    getChannel = (slug) => resolveDefaultChannel(service, slug);
  }
  const { data: channel, error: channelError } = await getChannel(channelSlug);
  if (channelError) {
    return { ok: false, status: 500, error: 'Unable to verify channel ownership.' };
  }
  if (!channel) {
    return { ok: false, status: 404, error: 'Broadcast channel not found.' };
  }

  const tenantIds = getUserTenantIds(user);
  const isOwner = channel.owner_user_id !== null && channel.owner_user_id === user.id;
  const inTenant = tenantIds.includes(channel.tenant_id);
  if (!isOwner && !inTenant) {
    return { ok: false, status: 403, error: 'Producer does not own this channel or tenant.' };
  }

  return { ok: true, mode: 'producer', userId: user.id, channelId: channel.id, tenantId: channel.tenant_id };
}

export async function verifyGuestCasterInvite(token: string, invite: InviteTokenState, now?: Date): Promise<InviteTokenEvaluation> {
  return verifyInviteToken(token, invite, now);
}

export async function authorizeGuestCasterForChannel(
  request: NextRequest | Request,
  channelSlug: string,
  requiredPermission?: GuestPermission,
  deps: AuthGuardDeps = {},
): Promise<GuestAuthResult> {
  const token = extractInviteToken(request, channelSlug);
  if (!token) {
    return { ok: false, status: 401, reason: 'missing_token', error: 'Guest caster invite token is required.' };
  }

  let tokenHash: string;
  try {
    tokenHash = await hashInviteToken(token);
  } catch {
    return { ok: false, status: 401, reason: 'hash_mismatch', error: 'Invalid guest caster invite token.' };
  }

  let getChannel = deps.getChannelBySlug;
  let getGuest = deps.getGuestByHash;
  if (!getChannel || !getGuest) {
    const service = await getDefaultServiceClient();
    if (!getChannel) getChannel = (slug) => resolveDefaultChannel(service, slug);
    if (!getGuest) getGuest = (channelId, hash) => resolveDefaultGuestByHash(service, channelId, hash);
  }

  const { data: channel, error: channelError } = await getChannel(channelSlug);
  if (channelError) {
    return { ok: false, status: 500, error: 'Unable to load broadcast channel.' };
  }
  if (!channel) {
    return { ok: false, status: 404, error: 'Broadcast channel not found.' };
  }

  const { data: guest, error: guestError } = await getGuest(channel.id, tokenHash);
  if (guestError) {
    return { ok: false, status: 500, error: 'Unable to verify guest caster invite.' };
  }
  if (!guest) {
    return { ok: false, status: 401, reason: 'hash_mismatch', error: 'Guest caster invite token is invalid.' };
  }

  const evaluation = await verifyGuestCasterInvite(
    token,
    {
      inviteTokenHash: guest.invite_token_hash,
      expiresAt: guest.expires_at,
      revokedAt: guest.revoked_at,
    },
    deps.now,
  );
  if (!evaluation.valid) {
    return {
      ok: false,
      status: 401,
      reason: evaluation.reason,
      error: `Guest caster invite token is ${evaluation.reason.replace('_', ' ')}.`,
    };
  }

  const permissions = Array.isArray(guest.permissions) ? guest.permissions : [];
  if (requiredPermission && !permissions.includes(requiredPermission)) {
    return {
      ok: false,
      status: 403,
      reason: 'missing_permission',
      error: `Guest caster lacks required permission: ${requiredPermission}.`,
    };
  }

  return {
    ok: true,
    mode: 'guest',
    guestCasterId: guest.id,
    channelId: channel.id,
    permissions,
  };
}

/**
 * Dual-mode guard for console APIs: if a guest invite token is presented, strictly
 * validate guest mode without falling through to producer cookies.
 */
export async function authorizeConsoleAccess(
  request: NextRequest | Request,
  channelSlug: string,
  requiredPermission?: GuestPermission,
  deps: AuthGuardDeps = {},
): Promise<ConsoleAuthResult> {
  if (extractInviteToken(request, channelSlug) !== null) {
    return authorizeGuestCasterForChannel(request, channelSlug, requiredPermission, deps);
  }
  return authorizeProducerForChannel(request, channelSlug, deps);
}

/**
 * OBS browser-source guard: enforces read-only HTTP methods and verifies an HMAC
 * overlay session token whenever `OVERLAY_TOKEN_SECRET` is configured.
 */
export async function authorizeOverlayReadOnly(
  request: NextRequest | Request,
  channelSlug: string,
  secret: string | undefined = process.env.OVERLAY_TOKEN_SECRET,
): Promise<OverlayAuthResult> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return { ok: false, status: 403, error: 'OBS overlay routes are strictly read-only.' };
  }

  const url = 'nextUrl' in request ? request.nextUrl : new URL(request.url);
  const sessionId = url.searchParams.get('session')?.trim() || null;
  if (!secret) {
    return { ok: true, mode: 'overlay_readonly', channelSlug, sessionId };
  }

  const token = (url.searchParams.get('token') ?? request.headers.get(OVERLAY_TOKEN_HEADER) ?? '').trim();
  if (!token || !sessionId) {
    return { ok: false, status: 401, error: 'Overlay session token is required.' };
  }

  const valid = await verifyOverlaySessionToken(token, channelSlug, sessionId, secret);
  if (!valid) {
    return { ok: false, status: 401, error: 'Overlay session token is invalid.' };
  }

  return { ok: true, mode: 'overlay_readonly', channelSlug, sessionId };
}

/**
 * Authorizes server-mediated overlay snapshot and SSE stream reads for producers,
 * guest casters (via channel-scoped HttpOnly cookie or header/query), and OBS viewers.
 */
export async function authorizeOverlayOrConsoleRead(
  request: NextRequest | Request,
  channelSlug: string,
  deps: AuthGuardDeps = {},
): Promise<OverlayOrConsoleReadResult> {
  if (extractInviteToken(request, channelSlug) !== null) {
    return authorizeGuestCasterForChannel(request, channelSlug, undefined, deps);
  }
  const url = 'nextUrl' in request ? request.nextUrl : new URL(request.url);
  const hasOverlaySignal =
    Boolean(url.searchParams.get('token')) ||
    Boolean(request.headers.get(OVERLAY_TOKEN_HEADER)) ||
    url.searchParams.get('mode') === 'overlay';
  if (hasOverlaySignal) {
    const secret = deps.overlayTokenSecret !== undefined ? deps.overlayTokenSecret : process.env.OVERLAY_TOKEN_SECRET;
    return authorizeOverlayReadOnly(request, channelSlug, secret);
  }
  return authorizeProducerForChannel(request, channelSlug, deps);
}
