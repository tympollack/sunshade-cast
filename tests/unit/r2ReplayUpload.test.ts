import { describe, expect, it, vi } from 'vitest';
import { decodeReplayPayload } from '../../packages/replay-viewer/src/loader';
import { encodeScrpReplayBinary, isValidScrpBuffer, uploadReplayToR2 } from '@cast-web/lib/r2ReplayUpload';

describe('SCRP replay encoding and R2 SigV4 upload', () => {
  it('encodes SCRP v1 binaries that round-trip through decodeReplayPayload', () => {
    const frame0 = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
    const frame1 = new Uint8Array([0, 0, 255, 255, 255, 255, 0, 255]);
    const encoded = encodeScrpReplayBinary([
      { timestampMs: 0, width: 2, height: 1, rgba: frame0 },
      { timestampMs: 100, width: 2, height: 1, rgba: frame1 },
    ]);

    expect(isValidScrpBuffer(encoded)).toBe(true);
    const copy = new ArrayBuffer(encoded.byteLength);
    new Uint8Array(copy).set(encoded);
    const decoded = decodeReplayPayload(copy);
    expect(decoded.frameCount).toBe(2);
    expect(decoded.durationMs).toBe(100);
    expect(Array.from(decoded.frames[1]!.rgba)).toEqual(Array.from(frame1));
  });

  it('signs immutable R2 PUT requests with AWS SigV4 headers', async () => {
    const captured: Array<{ url: string; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      captured.push(init ? { url, init } : { url });
      return new Response('', { status: 200 });
    });

    const bytes = encodeScrpReplayBinary([
      { timestampMs: 0, width: 1, height: 1, rgba: new Uint8Array([1, 2, 3, 255]) },
    ]);
    const result = await uploadReplayToR2('clips/arena/demo.scrp', bytes, {
      config: {
        endpoint: 'https://account.r2.cloudflarestorage.com',
        bucket: 'sunshade-replays-stag',
        accessKeyId: 'AKIA_TEST_KEY',
        secretAccessKey: 'SECRET_TEST_VALUE',
        region: 'auto',
        publicBaseUrl: 'https://replay-stag.sunshade.icu',
      },
      fetcher: fetcher as unknown as typeof fetch,
      now: new Date('2026-12-30T12:00:00.000Z'),
    });

    expect(result.replayUrl).toBe('https://replay-stag.sunshade.icu/clips/arena/demo.scrp');
    expect(captured).toHaveLength(1);
    const headers = captured[0]!.init!.headers as Record<string, string>;
    expect(headers['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(headers['Content-Type']).toBe('application/octet-stream');
    expect(headers['x-amz-date']).toBe('20261230T120000Z');
    expect(headers['x-amz-content-sha256']).toMatch(/^[a-f0-9]{64}$/);
    expect(headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY\/20261230\/auto\/s3\/aws4_request/);
  });
});
