import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface RelayChannelRow {
  id: string;
  slug: string;
  status: 'offline' | 'starting' | 'live' | 'degraded' | 'error' | 'archived';
  twitch_channel: string | null;
  stream_key_vault_path: string | null;
  ingest_input_url?: string | null;
}

export function createRelaySupabaseClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function fetchRelayChannels(supabase: SupabaseClient): Promise<RelayChannelRow[]> {
  const { data, error } = await supabase
    .schema('broadcast')
    .from('channels')
    .select('id,slug,status,twitch_channel,stream_key_vault_path')
    .in('status', ['starting', 'live', 'degraded']);

  if (error) throw new Error(`Unable to load relay channels: ${error.message}`);
  return (data ?? []) as RelayChannelRow[];
}

export async function updateChannelStatus(
  supabase: SupabaseClient,
  channelId: string,
  status: RelayChannelRow['status'],
): Promise<void> {
  const { data, error } = await supabase
    .schema('broadcast')
    .from('channels')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', channelId)
    .select('id');

  if (error) throw new Error(`Unable to update channel status: ${error.message}`);
  if (!data || data.length === 0) throw new Error('Unable to update channel status: channel was not found.');
}

/**
 * Resolves an encrypted RTMP stream key from Vault via a service-role RPC seam.
 * Callers must NEVER log the returned string.
 */
export async function resolveChannelStreamKey(supabase: SupabaseClient, vaultPath: string): Promise<string | null> {
  if (!vaultPath.trim()) return null;
  const { data, error } = await supabase.schema('broadcast').rpc('resolve_stream_key', { p_vault_path: vaultPath });
  if (error) throw new Error(`Unable to resolve channel stream key: ${error.message}`);
  return typeof data === 'string' && data.trim().length > 0 ? data.trim() : null;
}

/**
 * Constructs a Twitch RTMP ingest URL from a resolved stream key without ever logging it.
 */
export function buildTwitchRtmpUrl(streamKey: string, ingestBaseUrl = process.env.TWITCH_RTMP_INGEST_URL || 'rtmp://live.twitch.tv/app'): string {
  return `${ingestBaseUrl.replace(/\/$/, '')}/${streamKey}`;
}
