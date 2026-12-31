import { NextResponse, type NextRequest } from 'next/server';
import {
  authorizeGuestCasterForChannel,
  authorizeOverlayReadOnly,
  createProducerMiddlewareClient,
  extractInviteToken,
  getGuestInviteCookieName,
} from './lib/authGuard';

function extractRouteSlug(pathname: string, prefix: string): string | null {
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  const slug = rest.split('/')[0];
  return slug ? decodeURIComponent(slug) : null;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/overlay/')) {
    const channelSlug = extractRouteSlug(pathname, '/overlay/');
    if (!channelSlug) return NextResponse.json({ error: 'Overlay channel slug is required.' }, { status: 400 });
    const result = await authorizeOverlayReadOnly(request, channelSlug);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const response = NextResponse.next({ request });
    response.headers.set('x-cast-auth-mode', result.mode);
    return response;
  }

  if (pathname.startsWith('/console/')) {
    const channelSlug = extractRouteSlug(pathname, '/console/');
    const inviteToken = channelSlug ? extractInviteToken(request, channelSlug) : null;
    if (inviteToken && channelSlug) {
      if (!(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return NextResponse.json({ error: 'Guest invite verification is not configured.' }, { status: 503 });
      }
      const guestResult = await authorizeGuestCasterForChannel(request, channelSlug);
      if (!guestResult.ok) {
        return NextResponse.json({ error: guestResult.error, reason: guestResult.reason }, { status: guestResult.status });
      }
      const response = NextResponse.next({ request });
      // Path '/' allows console API routes (/api/channels/[slug]/overlay, /api/clips) to receive
      // the HttpOnly guest credential while the cookie name isolates access to this channelSlug.
      response.cookies.set(getGuestInviteCookieName(channelSlug), inviteToken, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV !== 'development',
        path: '/',
      });
      response.headers.set('x-cast-auth-mode', 'guest');
      return response;
    }

    const { supabase, getResponse } = createProducerMiddlewareClient(request);
    const { data, error } = await supabase.auth.getUser();
    if (!error && data.user) return getResponse();

    const hubUrl = process.env.NEXT_PUBLIC_HUB_URL || 'https://hub-stag.sunshade.icu';
    const signInUrl = new URL('/sign-in', hubUrl);
    signInUrl.searchParams.set('next', request.nextUrl.toString());
    return NextResponse.redirect(signInUrl);
  }

  return NextResponse.next({ request });
}

export const config = {
  matcher: ['/console/:path*', '/overlay/:path*'],
};
