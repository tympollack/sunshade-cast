import { createBrowserClient, type CookieOptions } from '@supabase/ssr';

function requiredPublicEnv(name: 'NEXT_PUBLIC_SUPABASE_URL' | 'NEXT_PUBLIC_SUPABASE_ANON_KEY'): string {
  const value = process.env[name];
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
