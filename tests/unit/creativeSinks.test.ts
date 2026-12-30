import { describe, expect, it, vi } from 'vitest';
import { CastOutputSinkRouter, type ICastOutputSink, type OpenCastFrame } from '@digitalcanopy/cast-core';
import {
  ArtNetWledOutputSink,
  encodeArtNetDmxPacket,
  encodeWledDrgbPacket,
  encodeWledJsonPayload,
} from '../../apps/rtmp-relay/src/sinks/artnetWledSink';
import { OscOutputSink, buildOscPacketsForFrame, encodeOscMessage } from '../../apps/rtmp-relay/src/sinks/oscSink';
import { WebMidiOutputSink, clampMidiByte } from '@cast-web/lib/sinks/webMidiSink';

const SAMPLE_FRAME: OpenCastFrame = {
  v: 1,
  id: 'staff-01',
  t: 5000,
  q: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
  w: [1.5, -2.0, 0.5],
  a: [3.0, 0.0, 0.0],
  analog: [0.5, 1.0],
  triggers: ['tap_head'],
};

describe('creative output sinks (OSC, WebMIDI, Art-Net/WLED)', () => {
  it('skips disabled sinks in CastOutputSinkRouter', () => {
    const disabledSend = vi.fn();
    const enabledSend = vi.fn();
    const router = new CastOutputSinkRouter();
    const disabled: ICastOutputSink = { name: 'off', enabled: false, send: disabledSend, close: () => undefined };
    const enabled: ICastOutputSink = { name: 'on', enabled: true, send: enabledSend, close: () => undefined };
    router.register(disabled);
    router.register(enabled);
    router.dispatch(SAMPLE_FRAME);
    expect(disabledSend).not.toHaveBeenCalled();
    expect(enabledSend).toHaveBeenCalledTimes(1);
  });

  it('encodes 4-byte aligned OSC 1.0 packets with correct type tags and float/int values', () => {
    const msg = encodeOscMessage('/cast/staff-01/quat', [0, 0.5, 0, 1]);
    expect(msg.byteLength % 4).toBe(0);
    expect(msg.subarray(0, 20).toString('utf8').replace(/\0+$/, '')).toBe('/cast/staff-01/quat');
    expect(msg.subarray(20, 28).toString('utf8').replace(/\0+$/, '')).toBe(',ffff');
    expect(msg.readFloatBE(32)).toBeCloseTo(0.5, 5);
    expect(msg.readFloatBE(40)).toBeCloseTo(1, 5);

    const packets: Buffer[] = [];
    const sink = new OscOutputSink({
      enabled: true,
      sendPacket: (packet) => packets.push(packet),
    });
    sink.send(SAMPLE_FRAME);
    expect(packets.length).toBe(6); // quat, omega, accel, analog/0, analog/1, trigger/tap_head
    expect(packets[0]?.subarray(0, 19).toString('utf8')).toBe('/cast/staff-01/quat');
    expect(buildOscPacketsForFrame(SAMPLE_FRAME).length).toBe(6);
  });

  it('clamps MIDI bytes strictly to 0..127 and emits CC plus Note On/Off messages', () => {
    expect(clampMidiByte(-10)).toBe(0);
    expect(clampMidiByte(200)).toBe(127);
    expect(clampMidiByte(63.6)).toBe(64);
    expect(clampMidiByte(Number.NaN)).toBe(0);

    const messages: number[][] = [];
    const midi = new WebMidiOutputSink({
      enabled: true,
      channel: 2,
      output: { send: (data) => messages.push(Array.from(data)) },
    });
    midi.send(SAMPLE_FRAME);
    expect(messages.length).toBeGreaterThan(0);
    for (const msg of messages) {
      expect(msg[1]).toBeGreaterThanOrEqual(0);
      expect(msg[1]).toBeLessThanOrEqual(127);
      expect(msg[2]).toBeGreaterThanOrEqual(0);
      expect(msg[2]).toBeLessThanOrEqual(127);
    }
    expect(messages.some((m) => m[0] === 0x92 && m[1] === 38)).toBe(true); // tap_head Note On
    expect(messages.some((m) => m[0] === 0x82 && m[1] === 38)).toBe(true); // tap_head Note Off
  });

  it('frames Art-Net OpDmx (530 bytes) and WLED UDP payloads under 5ms per frame', () => {
    const dmx = new Uint8Array([255, 128, 64, 32]);
    const artnet = encodeArtNetDmxPacket(dmx, { universe: 3, sequence: 7 });
    expect(artnet.byteLength).toBe(530);
    expect(artnet.subarray(0, 8).toString('ascii')).toBe('Art-Net\0');
    expect(artnet.readUInt16LE(8)).toBe(0x5000);
    expect(artnet.readUInt16BE(10)).toBe(14);
    expect(artnet.readUInt8(12)).toBe(7);
    expect(artnet.readUInt16LE(14)).toBe(3);
    expect(artnet.readUInt16BE(16)).toBe(512);
    expect(artnet[18]).toBe(255);

    const wledJson = encodeWledJsonPayload(SAMPLE_FRAME);
    expect(wledJson.on).toBe(true);
    expect(wledJson.seg[0]?.col[0]).toHaveLength(3);

    const drgb = encodeWledDrgbPacket(new Uint8Array([10, 20, 30]), 2);
    expect(drgb[0]).toBe(2);
    expect(drgb[1]).toBe(2);
    expect(drgb.byteLength).toBe(5);

    const sent: Buffer[] = [];
    const sink = new ArtNetWledOutputSink({ mode: 'artnet', enabled: true, sendPacket: (p) => sent.push(p) });
    // Warm up JIT once, then measure per-frame serialization latency.
    sink.send(SAMPLE_FRAME);
    const start = performance.now();
    for (let i = 0; i < 10; i += 1) sink.send(SAMPLE_FRAME);
    const avgMs = (performance.now() - start) / 10;
    expect(sent).toHaveLength(11);
    expect(avgMs).toBeLessThan(5);
  });
});
