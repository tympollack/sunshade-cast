import { describe, expect, it, vi } from 'vitest';
import {
  PLAYBACK_RATES,
  decodeReplayPayload,
  loadReplay,
  selectFrameIndexForElapsedMs,
} from '../../packages/replay-viewer/src/loader';

function buildValidScrpBuffer(frameCount = 3, width = 2, height = 2): ArrayBuffer {
  const frameBytes = width * height * 4;
  const totalBytes = 20 + frameCount * (4 + frameBytes);
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  bytes.set([0x53, 0x43, 0x52, 0x50], 0); // SCRP
  view.setUint32(4, 1, true); // version
  view.setUint32(8, frameCount, true);
  view.setUint32(12, (frameCount - 1) * 100, true);
  view.setUint16(16, width, true);
  view.setUint16(18, height, true);

  let offset = 20;
  for (let i = 0; i < frameCount; i += 1) {
    view.setUint32(offset, i * 100, true);
    offset += 4;
    bytes.fill(i * 40, offset, offset + frameBytes);
    offset += frameBytes;
  }
  return buffer;
}

describe('replay viewer loader and deterministic playback', () => {
  it('decodes a valid SCRP v1 replay payload and rejects invalid binaries', () => {
    const buffer = buildValidScrpBuffer(3, 2, 2);
    const decoded = decodeReplayPayload(buffer);
    expect(decoded.frameCount).toBe(3);
    expect(decoded.durationMs).toBe(200);
    expect(decoded.frames[1]?.timestampMs).toBe(100);
    expect(decoded.frames[2]?.rgba[0]).toBe(80);

    const badMagic = buffer.slice(0);
    new Uint8Array(badMagic)[0] = 0x58;
    expect(() => decodeReplayPayload(badMagic)).toThrow(/magic/i);

    const badVersion = buffer.slice(0);
    new DataView(badVersion).setUint32(4, 9, true);
    expect(() => decodeReplayPayload(badVersion)).toThrow(/version/i);

    expect(() => decodeReplayPayload(buffer.slice(0, 12))).toThrow(/too small/i);
    expect(() => decodeReplayPayload(buffer.slice(0, buffer.byteLength - 4))).toThrow(/truncated/i);
  });

  it('fetches replays with credentials omitted and force-cache', async () => {
    const buffer = buildValidScrpBuffer(2, 1, 1);
    const fetcher = vi.fn(async () => new Response(buffer, { status: 200 }));
    const payload = await loadReplay('https://replay-stag.sunshade.icu/demo.scrp', fetcher as unknown as typeof fetch);
    expect(payload.frameCount).toBe(2);
    expect(fetcher).toHaveBeenCalledWith('https://replay-stag.sunshade.icu/demo.scrp', {
      credentials: 'omit',
      cache: 'force-cache',
    });
  });

  it('selects frames deterministically across 0.5x, 1x, and 2x playback speeds', () => {
    expect(PLAYBACK_RATES).toEqual([0.5, 1, 2]);
    const frames = [{ timestampMs: 0 }, { timestampMs: 100 }, { timestampMs: 200 }, { timestampMs: 300 }];
    expect(selectFrameIndexForElapsedMs(frames, 100, 0.5)).toBe(0);
    expect(selectFrameIndexForElapsedMs(frames, 100, 1)).toBe(1);
    expect(selectFrameIndexForElapsedMs(frames, 100, 2)).toBe(2);
    expect(selectFrameIndexForElapsedMs(frames, 350, 1)).toBe(0); // wraps modulo duration
  });
});
