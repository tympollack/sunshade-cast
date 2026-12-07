import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const LOCAL_SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';

export interface BroadcastDbHarness {
  available: boolean;
  reason?: string;
  service?: SupabaseClient;
  anon?: SupabaseClient;
  cleanup: () => Promise<void>;
}

async function reachable(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/`, {
      method: 'HEAD',
      signal: AbortSignal.timeout(1_500),
    });
    return response.status < 500;
  } catch {
    return false;
  }
}

function isMissingBroadcastSchema(error: { code?: string; message?: string }): boolean {
  const message = error.message ?? '';
  return error.code === 'PGRST106' || error.code === '42P01' || /schema cache|broadcast|relation .* does not exist/i.test(message);
}

export async function createBroadcastDbHarness(): Promise<BroadcastDbHarness> {
  const cleanup = async () => undefined;
  if (!(await reachable(LOCAL_SUPABASE_URL))) {
    return {
      available: false,
      reason: `Local Docker Supabase is unreachable at ${LOCAL_SUPABASE_URL}. Start it from sunshade-db-platform before running npm run test:db.`,
      cleanup,
    };
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!serviceKey || !anonKey) {
    return {
      available: false,
      reason: 'SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_ANON_KEY (or SUPABASE_ANON_KEY) are required for integration tests.',
      cleanup,
    };
  }

  const service = createClient(LOCAL_SUPABASE_URL, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const anon = createClient(LOCAL_SUPABASE_URL, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: probeData, error: probeError } = await service.schema('broadcast').from('channels').select('id').limit(1);

  if (probeError && isMissingBroadcastSchema(probeError)) {
    return {
      available: false,
      reason: 'The broadcast schema is not exposed by local Supabase. Apply the broadcast migration in sunshade-db-platform first.',
      cleanup,
    };
  }
  if (probeError) {
    return { available: false, reason: `Broadcast schema probe failed: ${probeError.message}`, cleanup };
  }
  if (!Array.isArray(probeData)) {
    return { available: false, reason: 'Broadcast schema probe returned an unexpected response.', cleanup };
  }

  return { available: true, service, anon, cleanup };
}

export async function cleanupHarnessRows(service: SupabaseClient, slug: string): Promise<void> {
  const { data: channels, error: channelReadError } = await service.schema('broadcast').from('channels').select('id').eq('slug', slug);
  if (channelReadError) throw new Error(`cleanup channel lookup failed: ${channelReadError.message}`);
  const channelIds = (channels ?? []).map((row) => row.id);
  if (channelIds.length === 0) return;

  for (const table of ['clips', 'sessions', 'guest_casters'] as const) {
    const { data, error } = await service.schema('broadcast').from(table).delete().in('channel_id', channelIds).select('id');
    if (error) throw new Error(`cleanup ${table} failed: ${error.message}`);
    void data;
  }

  const { data, error } = await service.schema('broadcast').from('channels').delete().in('id', channelIds).select('id');
  if (error) throw new Error(`cleanup channels failed: ${error.message}`);
  void data;
}
