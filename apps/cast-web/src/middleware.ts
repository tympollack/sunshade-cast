import { NextResponse, type NextRequest } from 'next/server';
import { createProducerMiddlewareClient } from './lib/authGuard';

export async function middleware(request: NextRequest) {
  const { supabase, getResponse } = createProducerMiddlewareClient(request);
  const { data, error } = await supabase.auth.getUser();
  if (!error && data.user) return getResponse();

  const hubUrl = process.env.NEXT_PUBLIC_HUB_URL || 'https://hub-stag.sunshade.icu';
  const signInUrl = new URL('/sign-in', hubUrl);
  signInUrl.searchParams.set('next', request.nextUrl.toString());
  return NextResponse.redirect(signInUrl);
}

export const config = {
  matcher: ['/console/:path*'],
};
