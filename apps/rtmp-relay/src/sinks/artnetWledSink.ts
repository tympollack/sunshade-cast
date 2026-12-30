import { createSocket, type Socket } from 'node:dgram';
import type { ICastOutputSink, OpenCastFrame } from '@digitalcanopy/cast-core';

export const ARTNET_DEFAULT_PORT = 6454;
export const WLED_UDP_DEFAULT_PORT = 21324;
const ARTNET_HEADER_LEN = 18;
const DMX_UNIVERSE_LEN = 512;

export interface ArtNetPacketOptions {
  universe: number;
  sequence: number;
  physical?: number;
}

/**
 * Encodes a standard Art-Net OpDmx (0x5000 LE) UDP packet: 18-byte header + 512-byte DMX frame.
 */
export function encodeArtNetDmxPacket(dmxData: Uint8Array, options: ArtNetPacketOptions): Buffer {
  const out = Buffer.alloc(ARTNET_HEADER_LEN + DMX_UNIVERSE_LEN, 0);
  out.write('Art-Net\0', 0, 'ascii');
  out.writeUInt16LE(0x5000, 8); // OpDmx
  out.writeUInt16BE(14, 10); // ProtVer 14
  out.writeUInt8(options.sequence & 0xff, 12);
  out.writeUInt8((options.physical ?? 0) & 0xff, 13);
  out.writeUInt16LE(options.universe & 0x7fff, 14);
  out.writeUInt16BE(DMX_UNIVERSE_LEN, 16);

  const copyLen = Math.min(DMX_UNIVERSE_LEN, dmxData.byteLength);
  for (let i = 0; i < copyLen; i += 1) {
    out[ARTNET_HEADER_LEN + i] = dmxData[i] ?? 0;
  }
  return out;
}

/**
 * Maps OpenCastFrame kinetic velocity, arc direction, and triggers to RGB + dimmer + strobe DMX values.
 */
export function mapFrameToDmxChannels(frame: OpenCastFrame): Uint8Array {
  const dmx = new Uint8Array(DMX_UNIVERSE_LEN);
  const speed = frame.w ? Math.hypot(frame.w[0], frame.w[1], frame.w[2]) : 0;
  const energy = Math.max(0, Math.min(1, speed / 8));
  const arcBias = frame.q ? (frame.q[1] + 1) * 0.5 : 0.5;
  const triggered = Boolean(frame.triggers && frame.triggers.length > 0);

  const r = Math.round(Math.max(0, Math.min(1, energy * (1 - arcBias * 0.5) + (triggered ? 0.5 : 0))) * 255);
  const g = Math.round(Math.max(0, Math.min(1, arcBias * energy)) * 255);
  const b = Math.round(Math.max(0, Math.min(1, (1 - energy) * 0.4 + arcBias * 0.6)) * 255);
  const dimmer = Math.round((triggered ? 1 : Math.max(0.1, energy)) * 255);
  const strobe = triggered ? 200 : 0;

  dmx[0] = dimmer;
  dmx[1] = r;
  dmx[2] = g;
  dmx[3] = b;
  dmx[4] = strobe;
  return dmx;
}

export interface WledJsonPayload {
  on: boolean;
  bri: number;
  seg: Array<{ id: number; col: [[number, number, number]]; fx: number }>;
}

/**
 * Encodes a lightweight WLED JSON-UDP segment payload from an `OpenCastFrame`.
 */
export function encodeWledJsonPayload(frame: OpenCastFrame): WledJsonPayload {
  const dmx = mapFrameToDmxChannels(frame);
  return {
    on: true,
    bri: dmx[0] ?? 0,
    seg: [
      {
        id: 0,
        col: [[dmx[1] ?? 0, dmx[2] ?? 0, dmx[3] ?? 0]],
        fx: frame.triggers && frame.triggers.length > 0 ? 1 : 0,
      },
    ],
  };
}

/**
 * Encodes a WLED DRGB real-time UDP packet (`[2, timeoutSec, r, g, b, ...]`).
 */
export function encodeWledDrgbPacket(rgbChannels: Uint8Array, timeoutSec = 2): Buffer {
  const header = Buffer.from([2, timeoutSec & 0xff]);
  return Buffer.concat([header, Buffer.from(rgbChannels)]);
}

export interface ArtNetWledSinkOptions {
  mode?: 'artnet' | 'wled-json';
  host?: string;
  port?: number;
  universe?: number;
  enabled?: boolean;
  sendPacket?: (packet: Buffer, port: number, host: string) => void;
}

export class ArtNetWledOutputSink implements ICastOutputSink {
  readonly name: string;
  enabled: boolean;
  private readonly mode: 'artnet' | 'wled-json';
  private readonly host: string;
  private readonly port: number;
  private readonly universe: number;
  private readonly injectedSend: ((packet: Buffer, port: number, host: string) => void) | undefined;
  private sequence = 0;
  private socket: Socket | null = null;

  constructor(options: ArtNetWledSinkOptions = {}) {
    this.mode = options.mode ?? 'artnet';
    this.name = this.mode === 'artnet' ? 'artnet-dmx' : 'wled-json-udp';
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? (this.mode === 'artnet' ? ARTNET_DEFAULT_PORT : WLED_UDP_DEFAULT_PORT);
    this.universe = options.universe ?? 0;
    this.enabled = options.enabled ?? false;
    this.injectedSend = options.sendPacket;
  }

  private getSocket(): Socket {
    if (!this.socket) {
      this.socket = createSocket('udp4');
      this.socket.unref?.();
    }
    return this.socket;
  }

  send(frame: OpenCastFrame): void {
    if (!this.enabled) return;
    let packet: Buffer;
    if (this.mode === 'artnet') {
      this.sequence = (this.sequence + 1) & 0xff;
      packet = encodeArtNetDmxPacket(mapFrameToDmxChannels(frame), {
        universe: this.universe,
        sequence: this.sequence,
      });
    } else {
      packet = Buffer.from(JSON.stringify(encodeWledJsonPayload(frame)), 'utf8');
    }

    if (this.injectedSend) {
      this.injectedSend(packet, this.port, this.host);
    } else {
      this.getSocket().send(packet, this.port, this.host);
    }
  }

  close(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
