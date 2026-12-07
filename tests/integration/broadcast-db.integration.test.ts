import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, type TestContext } from 'vitest';
import { cleanupHarnessRows, createBroadcastDbHarness, type BroadcastDbHarness } from './helpers/db-test-harness';

let harness: BroadcastDbHarness;
const slug = `cast-it-${randomUUID().slice(0, 8)}`;
const tenantId = '00000000-0000-4000-8000-000000000000';

beforeAll(async () => {
  harness = await createBroadcastDbHarness();
  if (!harness.available) console.warn(`[integration-skip] ${harness.reason}`);
});

afterEach(async () => {
  if (harness?.available && harness.service) await cleanupHarnessRows(harness.service, slug);
});

function availableHarness(ctx: TestContext): BroadcastDbHarness {
  if (!harness.available) ctx.skip();
  return harness;
}

async function insertChannel(service: NonNullable<BroadcastDbHarness['service']>) {
  const now = new Date().toISOString();
  const { data, error } = await service
    .schema('broadcast')
    .from('channels')
    .insert({
      tenant_id: tenantId,
      owner_user_id: null,
      slug,
      display_name: 'Cast Integration Test Channel',
      status: 'live',
      twitch_channel: null,
      stream_key_vault_path: null,
      overlay_state: {},
      created_at: now,
      updated_at: now,
    })
    .select('id,slug,status')
    .single();

  if (error) throw error;
  if (!data) throw new Error('channels insert returned no row');
  return data;
}

describe('broadcast database integration contracts', () => {
  it('exposes broadcast.channels through local Docker Supabase', async (ctx) => {
    const db = availableHarness(ctx);
    const channel = await insertChannel(db.service!);
    expect(channel.slug).toBe(slug);
    expect(channel.status).toBe('live');

    const { data, error } = await db.service!.schema('broadcast').from('channels').select('id,slug,status').eq('id', channel.id);
    expect(error).toBeNull();
    expect(data?.[0]?.slug).toBe(slug);
  });

  it('exposes v_live_channels for live operational telemetry', async (ctx) => {
    const db = availableHarness(ctx);
    const channel = await insertChannel(db.service!);
    const { data, error } = await db.service!.schema('broadcast').from('v_live_channels').select('*').eq('id', channel.id).limit(1);
    expect(error).toBeNull();
    expect(Array.isArray(data)).toBe(true);
  });

  it('enforces RLS isolation for anonymous clients', async (ctx) => {
    const db = availableHarness(ctx);
    const channel = await insertChannel(db.service!);
    const { data, error } = await db.anon!.schema('broadcast').from('channels').select('id,slug').eq('id', channel.id);

    if (error) {
      expect(error.message).toMatch(/permission|row-level security|schema cache/i);
    } else {
      expect(data ?? []).toEqual([]);
    }
  });
});
