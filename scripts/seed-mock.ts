import { createClient } from '@supabase/supabase-js';

const TENANT_ZERO_ID = '00000000-0000-4000-8000-000000000000';
const TENANT_ZERO_CHANNEL_ID = '00000000-0000-4000-8000-0000000000c0';

async function main(): Promise<void> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:54321';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for seed:mock.');

  const supabase = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const now = new Date().toISOString();

  const { data: channel, error: channelError } = await supabase
    .schema('broadcast')
    .from('channels')
    .upsert({
      id: TENANT_ZERO_CHANNEL_ID,
      tenant_id: TENANT_ZERO_ID,
      owner_user_id: null,
      slug: 'tenant-zero',
      display_name: 'Tenant Zero Broadcast',
      status: 'offline',
      twitch_channel: null,
      stream_key_vault_path: null,
      overlay_state: {},
      updated_at: now,
    })
    .select('id,slug')
    .single();

  if (channelError) throw new Error(`Unable to seed Tenant 0 channel: ${channelError.message}`);
  if (!channel) throw new Error('Unable to seed Tenant 0 channel: no row returned.');

  const { data: clip, error: clipError } = await supabase
    .schema('broadcast')
    .from('clips')
    .insert({
      channel_id: channel.id,
      session_id: null,
      created_by_user_id: null,
      title: 'Tenant 0 sample replay clip',
      duration_ms: 3_000,
      replay_key: 'dev/tenant-zero/sample.scrp',
      metadata: { seededBy: 'scripts/seed-mock.ts' },
    })
    .select('id,title')
    .single();

  if (clipError) throw new Error(`Unable to seed sample clip: ${clipError.message}`);
  console.log(JSON.stringify({ seeded: true, channel: channel.slug, clipId: clip.id }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'seed failed');
  process.exitCode = 1;
});
