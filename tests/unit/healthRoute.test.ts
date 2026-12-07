import { describe, expect, it, vi } from 'vitest';
import { GET as castWebHealth } from '@cast-web/app/api/health/route';

describe('standardized cast-web /api/health route', () => {
  it('returns public healthy service metadata with cache disabled', async () => {
    vi.stubEnv('BUILD_TIME', '2026-12-07T20:00:00.000Z');
    vi.stubEnv('INTERNAL_HEALTH_TOKEN', 'internal-test-token');

    const response = await castWebHealth(new Request('http://cast-stag.sunshade.icu/api/health'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store, no-cache, must-revalidate');
    const body = await response.json();
    expect(body).toMatchObject({
      status: 'healthy',
      service: 'sunshade-cast-web',
      buildTime: '2026-12-07T20:00:00.000Z',
    });
    expect(body.timestamp).toEqual(expect.any(String));
    expect(body.metrics).toBeUndefined();
  });

  it('returns protected operational metrics only for the bearer internal health token', async () => {
    vi.stubEnv('BUILD_TIME', '2026-12-07T20:00:00.000Z');
    vi.stubEnv('INTERNAL_HEALTH_TOKEN', 'internal-test-token');

    const unauthorized = await castWebHealth(new Request('http://cast-stag.sunshade.icu/api/health', {
      headers: { authorization: 'Bearer wrong-token' },
    }));
    expect((await unauthorized.json()).metrics).toBeUndefined();

    const authorized = await castWebHealth(new Request('http://cast-stag.sunshade.icu/api/health', {
      headers: { authorization: 'Bearer internal-test-token' },
    }));
    const body = await authorized.json();
    expect(body.metrics).toEqual({
      activeStreams: null,
      relayUptimeSec: null,
      degradedChannels: [],
    });
  });
});
