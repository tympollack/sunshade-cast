import { createBrowserClient, createServerClient, type CookieOptions, type SetAllCookies } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';

function requiredPublicEnv(name: 'NEXT_PUBLIC_SUPABASE_URL' | 'NEXT_PUBLIC_SUPABASE_ANON_KEY'): string {
  const value = name === 'NEXT_PUBLIC_SUPABASE_URL' ? process.env.NEXT_PUBLIC_SUPABASE_URL : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function isSunshadeHost(hostname: string | undefined): boolean {
  return Boolean(hostname && (hostname === 'sunshade.icu' || hostname.endsWith('.sunshade.icu')));
}

export function getSharedCookieOptions(hostname?: string): CookieOptions {
  const options: CookieOptions = {
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV !== 'development',
  };
  if (isSunshadeHost(hostname)) options.domain = '.sunshade.icu';
  return options;
}

export function createSupabaseBrowserClient(hostname?: string) {
  return createBrowserClient(requiredPublicEnv('NEXT_PUBLIC_SUPABASE_URL'), requiredPublicEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'), {
    cookieOptions: getSharedCookieOptions(hostname ?? (typeof window === 'undefined' ? undefined : window.location.hostname)),
  });
}

export async function createSupabaseServerClient(hostname?: string) {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const forwardedHost = headerStore.get('x-forwarded-host') ?? headerStore.get('host') ?? undefined;
  const effectiveHostname = hostname ?? forwardedHost?.split(':')[0];
  return createServerClient(requiredPublicEnv('NEXT_PUBLIC_SUPABASE_URL'), requiredPublicEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'), {
    cookieOptions: getSharedCookieOptions(effectiveHostname),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookieValues: Parameters<SetAllCookies>[0]) {
        try {
          cookieValues.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server components cannot mutate cookies; route handlers and middleware can.
        }
      },
    },
  });
}

export function hasServiceRoleConfig(): boolean {
  return Boolean((process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function createServiceRoleClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
