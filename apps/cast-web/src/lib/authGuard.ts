import { createServerClient, type SetAllCookies } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { verifyInviteToken, type InviteTokenEvaluation, type InviteTokenState } from '@digitalcanopy/cast-core/security/inviteToken';
import { getSharedCookieOptions } from './supabase';

function requiredPublicEnv(name: 'NEXT_PUBLIC_SUPABASE_URL' | 'NEXT_PUBLIC_SUPABASE_ANON_KEY'): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

export function createProducerMiddlewareClient(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(requiredPublicEnv('NEXT_PUBLIC_SUPABASE_URL'), requiredPublicEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'), {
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

export async function verifyGuestCasterInvite(token: string, invite: InviteTokenState): Promise<InviteTokenEvaluation> {
  return verifyInviteToken(token, invite);
}
