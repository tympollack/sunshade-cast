import { describe, expect, it } from 'vitest';
import {
  OPEN_CAST_BINARY_FRAME_BYTES,
  decodeOpenCastBinary,
  decodeOpenCastNdjsonLine,
  decodeOpenCastNdjsonStream,
  encodeOpenCastBinary,
  encodeOpenCastNdjson,
  openCastFrameSchema,
  type OpenCastFrame,
} from '@digitalcanopy/cast-core';

describe('Open Cast Wire Protocol v1', () => {
  const sampleFrame: OpenCastFrame = {
    v: 1,
    id: 'dev-0042',
    t: 12_480,
    q: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
    w: [0.125, -1.45, 0.03],
    a: [0.01, 0.04, -0.02],
    analog: [0.62, 0.18],
    triggers: ['plant', 'tap_head'],
  };

  it('round-trips NDJSON frames losslessly and rejects malformed input safely', () => {
    const line = encodeOpenCastNdjson(sampleFrame);
    expect(line.endsWith('\n')).toBe(true);
    const decoded = decodeOpenCastNdjsonLine(line);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.frame).toEqual(sampleFrame);
    }

    expect(decodeOpenCastNdjsonLine('').ok).toBe(false);
    expect(decodeOpenCastNdjsonLine('{not-json').ok).toBe(false);
    expect(decodeOpenCastNdjsonLine(JSON.stringify({ v: 2, id: 'x', t: 1 })).ok).toBe(false);
    expect(decodeOpenCastNdjsonLine(JSON.stringify({ v: 1, id: 'x', t: 1, analog: [1.5] })).ok).toBe(false);
    expect(decodeOpenCastNdjsonLine(JSON.stringify({ v: 1, id: 'x', t: 1, q: [0, 0, 0, 0] })).ok).toBe(false);

    const stream = decodeOpenCastNdjsonStream(`${line}{bad}\n${line}`);
    expect(stream.frames).toHaveLength(2);
    expect(stream.errors).toHaveLength(1);
    expect(stream.errors[0]?.line).toBe(2);
  });

  it('round-trips compact 32-byte little-endian binary frames within quantization tolerances', () => {
    const bytes = encodeOpenCastBinary(sampleFrame);
    expect(bytes.byteLength).toBe(OPEN_CAST_BINARY_FRAME_BYTES);
    expect(bytes[0]).toBe(0xca);
    expect(bytes[1]).toBe(1);

    const decoded = decodeOpenCastBinary(bytes);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.frame.v).toBe(1);
      expect(decoded.frame.id).toBe('dev-0042');
      expect(decoded.frame.t).toBe(sampleFrame.t);
      expect(decoded.frame.triggers).toEqual(['plant', 'tap_head']);
      expect(decoded.frame.q?.[1]).toBeCloseTo(Math.SQRT1_2, 3);
      expect(decoded.frame.q?.[3]).toBeCloseTo(Math.SQRT1_2, 3);
      expect(decoded.frame.w?.[1]).toBeCloseTo(-1.45, 2);
      expect(decoded.frame.a?.[1]).toBeCloseTo(0.04, 2);
      expect(decoded.frame.analog?.[0]).toBeCloseTo(0.62, 2);
      expect(decoded.frame.analog?.[1]).toBeCloseTo(0.18, 2);
    }

    const withResolver = decodeOpenCastBinary(bytes, { resolveDeviceId: () => 'staff-alpha' });
    expect(withResolver.ok && withResolver.frame.id).toBe('staff-alpha');
  });

  it('rejects truncated, bad-magic, and wrong-version binary frames', () => {
    expect(decodeOpenCastBinary(new Uint8Array(10)).ok).toBe(false);
    const bad = encodeOpenCastBinary(sampleFrame);
    bad[0] = 0x00;
    expect(decodeOpenCastBinary(bad).ok).toBe(false);
    bad[0] = 0xca;
    bad[1] = 2;
    expect(decodeOpenCastBinary(bad).ok).toBe(false);
  });

  it('enforces analog max length of 8 channels', () => {
    expect(openCastFrameSchema.safeParse({ v: 1, id: 'p', t: 0, analog: new Array(8).fill(0.5) }).success).toBe(true);
    expect(openCastFrameSchema.safeParse({ v: 1, id: 'p', t: 0, analog: new Array(9).fill(0.5) }).success).toBe(false);
  });
});
