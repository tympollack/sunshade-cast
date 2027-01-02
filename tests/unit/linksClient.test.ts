import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '@digitalcanopy/cast-core';
import {
  CAST_CLIP_CHANNEL_TAG,
  LINKS_PROD_API_URL,
  LINKS_STAG_API_URL,
  buildCastClipSlug,
  mintCastClipShortlink,
  resolveLinksApiUrl,
} from '@cast-web/lib/linksClient';

const mockAuthorizeConsoleAccess = vi.fn();
const mockCreateServiceRoleClient = vi.fn();

vi.mock('@cast-web/lib/authGuard', () => ({
  authorizeConsoleAccess: (...args: unknown[]) => mockAuthorizeConsoleAccess(...args),
}));

vi.mock('@cast-web/lib/supabase', () => ({
  createServiceRoleClient: () => mockCreateServiceRoleClient(),
}));

import { POST as createClip } from '@cast-web/app/api/clips/route';

function createMockSupabase(options: {
  channel?: { id: string; slug: string } | null;
  channelError?: { message: string } | null;
  insertedClip?: Record<string, unknown> | null;
  insertError?: { message: string } | null;
  updatedClip?: Record<string, unknown> | null;
  updateError?: { message: string } | null;
}) {
  const updateCalls: unknown[] = [];

  const client = {
    schema: vi.fn(() => ({
      from: vi.fn((table: string) => {
        if (table === 'channels') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                maybeSingle: vi.fn(async () => ({
                  data: options.channel ?? null,
                  error: options.channelError ?? null,
                })),
              })),
            })),
          };
        }
        if (table === 'clips') {
          return {
            insert: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn(async () => ({
                  data: options.insertedClip ?? null,
                  error: options.insertError ?? null,
                })),
              })),
            })),
            update: vi.fn((payload: unknown) => {
              updateCalls.push(payload);
              return {
                eq: vi.fn(() => ({
                  select: vi.fn(() => ({
                    single: vi.fn(async () => ({
                      data: options.updatedClip ?? null,
                      error: options.updateError ?? null,
                    })),
                  })),
                })),
              };
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      }),
    })),
  };

  return { client, updateCalls };
}

describe('sunshade-links client', () => {
  it('resolves staging and production origins without using -staging', () => {
    vi.stubEnv('LINKS_API_URL', '');
    vi.stubEnv('SUNSHADE_ENV', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('NEXT_PUBLIC_CAST_URL', 'https://cast-stag.sunshade.icu');
    expect(resolveLinksApiUrl()).toBe(LINKS_STAG_API_URL);

    vi.stubEnv('NEXT_PUBLIC_CAST_URL', 'https://cast.sunshade.icu');
    expect(resolveLinksApiUrl()).toBe(LINKS_PROD_API_URL);

    vi.stubEnv('NEXT_PUBLIC_CAST_URL', '');
    vi.stubEnv('SUNSHADE_ENV', 'production');
    expect(resolveLinksApiUrl()).toBe(LINKS_PROD_API_URL);

    expect(resolveLinksApiUrl('https://links.example.test///')).toBe('https://links.example.test');
    expect(() => resolveLinksApiUrl('ftp://links.sunshade.icu')).toThrow(/http or https/i);
  });

  it('mints cast_clip shortlinks and redacts token/authorization headers in NDJSON logs', async () => {
    const lines: string[] = [];
    const logger = createLogger({ service: 'sunshade-cast-web-test', writer: (line) => lines.push(line) });
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const apiKey = 'super-secret-master-key-12345';

    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      captured.push(init ? { url, init } : { url });
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'lnk-1',
            slug: 'cast-1234567890ab',
            destination_url: 'https://cast-stag.sunshade.icu/replay/1234567890abcdef',
            channel_tag: CAST_CLIP_CHANNEL_TAG,
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    });

    const minted = await mintCastClipShortlink(
      {
        clipId: '1234567890abcdef',
        destinationUrl: 'https://cast-stag.sunshade.icu/replay/1234567890abcdef',
        title: 'Clutch checkout',
      },
      {
        baseUrl: LINKS_STAG_API_URL,
        apiKey,
        fetcher: fetcher as unknown as typeof fetch,
        logger,
      },
    );

    expect(captured).toHaveLength(1);
    expect(captured[0]!.url).toBe(`${LINKS_STAG_API_URL}/api/v1/links`);
    const requestBody = JSON.parse(String(captured[0]!.init?.body));
    expect(requestBody).toMatchObject({
      slug: buildCastClipSlug('1234567890abcdef'),
      channel_tag: 'cast_clip',
      is_active: true,
    });
    expect(minted.short_url).toBe(`${LINKS_STAG_API_URL}/cast-1234567890ab`);

    expect(lines.length).toBeGreaterThanOrEqual(2);
    for (const line of lines) {
      expect(line).not.toContain(apiKey);
      expect(line).not.toContain(`Bearer ${apiKey}`);
    }
    const startLog = JSON.parse(lines[0]!);
    expect(startLog.meta.headers.authorization).toBe('[REDACTED]');
  });

  it('scrubs leaked secrets from failed links API responses and rejects wrong channel_tag', async () => {
    const lines: string[] = [];
    const logger = createLogger({ service: 'sunshade-cast-web-test', writer: (line) => lines.push(line) });
    const apiKey = 'master-key-should-not-leak';

    const failingFetcher = vi.fn(async () => new Response(
      JSON.stringify({ error: `Rejected token ${apiKey} with Bearer leaked-tok` }),
      { status: 401 },
    ));

    await expect(
      mintCastClipShortlink(
        { clipId: 'clip-err-1234', destinationUrl: 'https://cast-stag.sunshade.icu/replay/clip-err-1234', title: 'Bad auth' },
        { baseUrl: LINKS_PROD_API_URL, apiKey, fetcher: failingFetcher as unknown as typeof fetch, logger },
      ),
    ).rejects.toThrow(/\[REDACTED\]/);

    for (const line of lines) {
      expect(line).not.toContain(apiKey);
      expect(line).not.toContain('leaked-tok');
    }

    const wrongTagFetcher = vi.fn(async () => new Response(
      JSON.stringify({
        success: true,
        data: {
          id: 'lnk-bad',
          slug: 'cast-clipwrongtag',
          destination_url: 'https://cast.sunshade.icu/replay/clip-wrong-tag',
          channel_tag: 'wrong_tag',
        },
      }),
      { status: 201 },
    ));

    await expect(
      mintCastClipShortlink(
        { clipId: 'clip-wrong-tag', destinationUrl: 'https://cast.sunshade.icu/replay/clip-wrong-tag', title: 'Wrong tag' },
        { baseUrl: LINKS_PROD_API_URL, apiKey, fetcher: wrongTagFetcher as unknown as typeof fetch, logger },
      ),
    ).rejects.toThrow(/unexpected minting response/i);
  });

  it('fails cleanly when SUNSHADE_MASTER_API_KEY is missing', async () => {
    vi.stubEnv('SUNSHADE_MASTER_API_KEY', '');
    await expect(
      mintCastClipShortlink(
        { clipId: 'clip-no-key', destinationUrl: 'https://cast-stag.sunshade.icu/replay/clip-no-key', title: 'No key' },
        { baseUrl: LINKS_STAG_API_URL },
      ),
    ).rejects.toThrow(/SUNSHADE_MASTER_API_KEY/);
  });
});

describe('POST /api/clips shortlink minting and persistence', () => {
  it('mints a cast_clip shortlink and persists it in broadcast.clips.metadata', async () => {
    vi.stubEnv('LINKS_API_URL', LINKS_STAG_API_URL);
    vi.stubEnv('SUNSHADE_MASTER_API_KEY', 'test-links-key');
    vi.stubEnv('NEXT_PUBLIC_CAST_URL', 'https://cast-stag.sunshade.icu');

    mockAuthorizeConsoleAccess.mockResolvedValue({ ok: true, channelId: 'ch-1', role: 'producer' });

    const insertedClip = {
      id: '11111111-2222-4333-8444-555555555555',
      title: 'Triple 20 finish',
      replay_key: 'clips/arena/t20.scrp',
      replay_url: 'https://replay-stag.sunshade.icu/clips/arena/t20.scrp',
      metadata: { matchId: 'match-9' },
      created_at: '2026-12-30T12:00:00.000Z',
    };
    const persistedShortlink = {
      id: 'lnk-clip-1',
      slug: 'cast-11111111-222',
      url: 'https://links-stag.sunshade.icu/cast-11111111-222',
      destination_url: 'https://cast-stag.sunshade.icu/replay/11111111-2222-4333-8444-555555555555',
      channel_tag: 'cast_clip',
    };
    const updatedClip = {
      ...insertedClip,
      metadata: { ...insertedClip.metadata, shortlink: persistedShortlink },
    };

    const { client, updateCalls } = createMockSupabase({
      channel: { id: 'ch-1', slug: 'arena-one' },
      insertedClip,
      updatedClip,
    });
    mockCreateServiceRoleClient.mockReturnValue(client);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: persistedShortlink.id,
            slug: persistedShortlink.slug,
            destination_url: persistedShortlink.destination_url,
            channel_tag: 'cast_clip',
            short_url: persistedShortlink.url,
          },
        }),
        { status: 201 },
      ),
    );

    const response = await createClip(
      new Request('http://localhost:3007/api/clips', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          channelSlug: 'arena-one',
          title: 'Triple 20 finish',
          durationMs: 12000,
          replayKey: 'clips/arena/t20.scrp',
          metadata: { matchId: 'match-9' },
        }),
      }),
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.shortlinkWarning).toBeNull();
    expect(body.shortlink).toMatchObject({ channel_tag: 'cast_clip', short_url: persistedShortlink.url });
    expect(body.clip.metadata.shortlink).toEqual(persistedShortlink);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]![1]?.body));
    expect(sentBody.destination_url).toBe('https://cast-stag.sunshade.icu/replay/11111111-2222-4333-8444-555555555555');
    expect(sentBody.channel_tag).toBe('cast_clip');

    expect(updateCalls).toEqual([
      { metadata: { matchId: 'match-9', shortlink: persistedShortlink } },
    ]);
  });

  it('returns 201 with warning when shortlink minting or metadata persistence fails', async () => {
    vi.stubEnv('LINKS_API_URL', LINKS_STAG_API_URL);
    vi.stubEnv('SUNSHADE_MASTER_API_KEY', 'test-links-key');

    mockAuthorizeConsoleAccess.mockResolvedValue({ ok: true, channelId: 'ch-1', role: 'producer' });
    const insertedClip = {
      id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      title: 'Clip with db warn',
      replay_key: 'clips/arena/warn.scrp',
      replay_url: null,
      metadata: {},
      created_at: '2026-12-30T12:00:00.000Z',
    };

    const { client } = createMockSupabase({
      channel: { id: 'ch-1', slug: 'arena-one' },
      insertedClip,
      updateError: { message: 'write failed' },
    });
    mockCreateServiceRoleClient.mockReturnValue(client);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'lnk-warn',
            slug: 'cast-aaaaaaaa-bbb',
            destination_url: 'https://cast-stag.sunshade.icu/replay/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
            channel_tag: 'cast_clip',
          },
        }),
        { status: 201 },
      ),
    );

    const response = await createClip(
      new Request('https://cast-stag.sunshade.icu/api/clips', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          channelSlug: 'arena-one',
          title: 'Clip with db warn',
          durationMs: 5000,
          replayKey: 'clips/arena/warn.scrp',
        }),
      }),
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.shortlink).toMatchObject({ channel_tag: 'cast_clip' });
    expect(body.shortlinkWarning).toMatch(/persisting shortlink metadata failed/i);
  });

  it('returns 500 and skips shortlink minting when Supabase clip insert errors', async () => {
    vi.stubEnv('LINKS_API_URL', LINKS_STAG_API_URL);
    vi.stubEnv('SUNSHADE_MASTER_API_KEY', 'test-links-key');

    mockAuthorizeConsoleAccess.mockResolvedValue({ ok: true, channelId: 'ch-1', role: 'producer' });
    const { client } = createMockSupabase({
      channel: { id: 'ch-1', slug: 'arena-one' },
      insertError: { message: 'insert failed' },
    });
    mockCreateServiceRoleClient.mockReturnValue(client);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const response = await createClip(
      new Request('https://cast-stag.sunshade.icu/api/clips', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          channelSlug: 'arena-one',
          title: 'Failed clip',
          durationMs: 5000,
          replayKey: 'clips/arena/fail.scrp',
        }),
      }),
    );

    expect(response.status).toBe(500);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
