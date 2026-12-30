import { createLogger } from '@digitalcanopy/cast-core';
import { startHealthServer } from './healthServer.js';
import { RelayManager, type RelayTarget } from './relayManager.js';
import {
  buildTwitchRtmpUrl,
  createRelaySupabaseClient,
  fetchRelayChannels,
  resolveChannelStreamKey,
  updateChannelStatus,
} from './lib/supabase.js';

const logger = createLogger({ service: 'sunshade-cast-relay' });

let activeSupabase: ReturnType<typeof createRelaySupabaseClient> | null = null;

function getSupabaseClient() {
  if (!activeSupabase) activeSupabase = createRelaySupabaseClient();
  return activeSupabase;
}

const relayManager = new RelayManager({
  logger,
  onStatusChange: async (channelId, status) => {
    try {
      const supabase = getSupabaseClient();
      await updateChannelStatus(supabase, channelId, status);
    } catch (error) {
      logger.warn('failed to persist relay channel status', { channelId, status, error });
    }
  },
});

const server = startHealthServer(() => relayManager.getTelemetry());

async function pollRelayChannels(): Promise<void> {
  try {
    const supabase = getSupabaseClient();
    const channels = await fetchRelayChannels(supabase);
    logger.info('relay channel poll completed', { channelCount: channels.length });

    const targets: RelayTarget[] = [];
    for (const channel of channels) {
      if (!channel.stream_key_vault_path) continue;
      try {
        const streamKey = await resolveChannelStreamKey(supabase, channel.stream_key_vault_path);
        if (!streamKey) continue;
        const outputUrl = buildTwitchRtmpUrl(streamKey);
        targets.push(
          channel.ingest_input_url
            ? { channelId: channel.id, slug: channel.slug, inputUrl: channel.ingest_input_url, outputUrl, mode: 'live' }
            : { channelId: channel.id, slug: channel.slug, outputUrl, mode: 'slate' },
        );
      } catch (error) {
        logger.warn('stream key resolution unavailable for channel', { channelId: channel.id, slug: channel.slug, error });
      }
    }

    if (targets.length > 0 || channels.length === 0) {
      relayManager.syncTargets(targets);
    }
  } catch (error) {
    logger.error('relay channel poll failed', { error });
  }
}

const pollTimer = setInterval(() => void pollRelayChannels(), 30_000);
void pollRelayChannels();

function shutdown(signal: string): void {
  logger.info('shutdown requested', { signal });
  clearInterval(pollTimer);
  relayManager.stopAll();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
