import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { RelayTarget } from '../relayManager.js';

export interface RelayChannelRow {
  id: string;
  slug: string;
  status: 'offline' | 'starting' | 'live' | 'degraded' | 'error' | 'archived';
  twitch_channel: string | null;
  stream_key_vault_path: string | null;
  overlay_state?: Record<string, unknown> | null;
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
    .select('id,slug,status,twitch_channel,stream_key_vault_path,overlay_state')
    .in('status', ['starting', 'live', 'degraded']);

  if (error) throw new Error(`Unable to load relay channels: ${error.message}`);
  return (data ?? []) as RelayChannelRow[];
}

/**
 * Updates observed relay status ONLY when the channel is still in an eligible
 * active state (`starting`, `live`, `degraded`). Prevents overwriting `archived`
 * or explicitly `offline` channels.
 */
export async function updateChannelStatus(
  supabase: SupabaseClient,
  channelId: string,
  status: RelayChannelRow['status'],
): Promise<boolean> {
  const { data, error } = await supabase
    .schema('broadcast')
    .from('channels')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', channelId)
    .in('status', ['starting', 'live', 'degraded'])
    .select('id');

  if (error) throw new Error(`Unable to update channel status: ${error.message}`);
  return Boolean(data && data.length > 0);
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

/**
 * Resolves a live ingest input URL from channel row fields or an optional default base URL.
 * Returns `undefined` when no live input is configured so the relay falls back to slate mode.
 */
export function resolveChannelInputUrl(
  channel: RelayChannelRow,
  defaultInputBaseUrl: string | undefined = process.env.RELAY_DEFAULT_INPUT_BASE_URL,
): string | undefined {
  if (typeof channel.ingest_input_url === 'string' && channel.ingest_input_url.trim().length > 0) {
    return channel.ingest_input_url.trim();
  }
  const overlayInput = channel.overlay_state?.ingest_input_url;
  if (typeof overlayInput === 'string' && overlayInput.trim().length > 0) {
    return overlayInput.trim();
  }
  if (typeof defaultInputBaseUrl === 'string' && defaultInputBaseUrl.trim().length > 0) {
    return `${defaultInputBaseUrl.trim().replace(/\/$/, '')}/${encodeURIComponent(channel.slug)}`;
  }
  return undefined;
}

export interface BuildRelayTargetsOptions {
  defaultInputBaseUrl?: string | undefined;
  ingestBaseUrl?: string | undefined;
  onResolutionError?: (channel: RelayChannelRow, error: unknown) => void;
}

export async function buildRelayTargets(
  channels: RelayChannelRow[],
  resolveKey: (vaultPath: string) => Promise<string | null>,
  options: BuildRelayTargetsOptions = {},
): Promise<RelayTarget[]> {
  const targets: RelayTarget[] = [];
  for (const channel of channels) {
    if (!channel.stream_key_vault_path) continue;
    try {
      const streamKey = await resolveKey(channel.stream_key_vault_path);
      if (!streamKey) continue;
      const outputUrl = buildTwitchRtmpUrl(streamKey, options.ingestBaseUrl);
      const inputUrl = resolveChannelInputUrl(channel, options.defaultInputBaseUrl);
      targets.push(
        inputUrl
          ? { channelId: channel.id, slug: channel.slug, inputUrl, outputUrl, mode: 'live' }
          : { channelId: channel.id, slug: channel.slug, outputUrl, mode: 'slate' },
      );
    } catch (error) {
      options.onResolutionError?.(channel, error);
    }
  }
  return targets;
}
