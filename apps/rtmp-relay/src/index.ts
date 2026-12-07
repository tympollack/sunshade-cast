import { createLogger } from '@digitalcanopy/cast-core';
import { startHealthServer } from './healthServer.js';
import { RelayManager } from './relayManager.js';
import { createRelaySupabaseClient, fetchRelayChannels } from './lib/supabase.js';

const logger = createLogger({ service: 'sunshade-cast-relay' });
const relayManager = new RelayManager({ logger });
const server = startHealthServer(() => relayManager.getTelemetry());

async function pollRelayChannels(): Promise<void> {
  try {
    const supabase = createRelaySupabaseClient();
    const channels = await fetchRelayChannels(supabase);
    logger.info('relay channel poll completed', { channelCount: channels.length });
    // RTMP targets are materialized only after the Vault stream-key contract lands in sunshade-db-platform.
    // This supervisor intentionally never derives or logs stream keys in this repository.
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
