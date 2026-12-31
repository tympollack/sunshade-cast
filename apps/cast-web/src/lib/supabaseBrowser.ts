import { createBrowserClient, type CookieOptions } from '@supabase/ssr';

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

export function getPublicSupabaseConfig(): { url: string; anonKey: string } {
  // Static property reads are required so Next.js inlines NEXT_PUBLIC_* into browser bundles.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url) throw new Error('NEXT_PUBLIC_SUPABASE_URL is required.');
  if (!anonKey) throw new Error('NEXT_PUBLIC_SUPABASE_ANON_KEY is required.');
  return { url, anonKey };
}

export function createSupabaseBrowserClient(hostname?: string) {
  const { url, anonKey } = getPublicSupabaseConfig();
  return createBrowserClient(url, anonKey, {
    cookieOptions: getSharedCookieOptions(hostname ?? (typeof window === 'undefined' ? undefined : window.location.hostname)),
  });
}
