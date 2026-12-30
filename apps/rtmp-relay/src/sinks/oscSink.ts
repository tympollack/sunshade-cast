import { createSocket, type Socket } from 'node:dgram';
import type { ICastOutputSink, OpenCastFrame } from '@digitalcanopy/cast-core';

export type OscArg = number | string | { type: 'i'; value: number } | { type: 'f'; value: number };

export function sanitizeOscSegment(segment: string): string {
  const cleaned = segment.replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || 'unknown';
}

/**
 * Encodes an OSC 1.0 null-terminated string padded to a 4-byte boundary.
 */
export function encodeOscString(value: string): Buffer {
  const raw = Buffer.from(value, 'utf8');
  const paddedLen = Math.ceil((raw.length + 1) / 4) * 4;
  const out = Buffer.alloc(paddedLen, 0);
  raw.copy(out, 0);
  return out;
}

/**
 * Encodes an OSC 1.0 message (`address` + `,typetags` + big-endian arguments).
 */
export function encodeOscMessage(address: string, args: OscArg[]): Buffer {
  const parts: Buffer[] = [encodeOscString(address)];
  let typeTags = ',';
  const payloadParts: Buffer[] = [];

  for (const arg of args) {
    if (typeof arg === 'string') {
      typeTags += 's';
      payloadParts.push(encodeOscString(arg));
    } else if (typeof arg === 'number') {
      typeTags += 'f';
      const buf = Buffer.allocUnsafe(4);
      buf.writeFloatBE(arg, 0);
      payloadParts.push(buf);
    } else if (arg.type === 'i') {
      typeTags += 'i';
      const buf = Buffer.allocUnsafe(4);
      buf.writeInt32BE(arg.value | 0, 0);
      payloadParts.push(buf);
    } else {
      typeTags += 'f';
      const buf = Buffer.allocUnsafe(4);
      buf.writeFloatBE(arg.value, 0);
      payloadParts.push(buf);
    }
  }

  parts.push(encodeOscString(typeTags), ...payloadParts);
  return Buffer.concat(parts);
}

/**
 * Maps an `OpenCastFrame` v1 into OSC 1.0 UDP packets for TouchDesigner,
 * Blender, Resolume, and Max/MSP.
 */
export function buildOscPacketsForFrame(frame: OpenCastFrame): Buffer[] {
  const device = sanitizeOscSegment(frame.id);
  const packets: Buffer[] = [];

  if (frame.q) {
    packets.push(encodeOscMessage(`/cast/${device}/quat`, [frame.q[0], frame.q[1], frame.q[2], frame.q[3]]));
  }
  if (frame.w) {
    packets.push(encodeOscMessage(`/cast/${device}/omega`, [frame.w[0], frame.w[1], frame.w[2]]));
  }
  if (frame.a) {
    packets.push(encodeOscMessage(`/cast/${device}/accel`, [frame.a[0], frame.a[1], frame.a[2]]));
  }
  if (frame.analog) {
    for (let i = 0; i < frame.analog.length; i += 1) {
      const value = frame.analog[i];
      if (value !== undefined) {
        packets.push(encodeOscMessage(`/cast/${device}/analog/${i}`, [value]));
      }
    }
  }
  if (frame.triggers) {
    for (const trig of frame.triggers) {
      packets.push(encodeOscMessage(`/cast/${device}/trigger/${sanitizeOscSegment(trig)}`, [{ type: 'i', value: 1 }]));
    }
  }

  return packets;
}

export interface OscSinkOptions {
  host?: string;
  port?: number;
  enabled?: boolean;
  sendPacket?: (packet: Buffer, port: number, host: string) => void;
}

export class OscOutputSink implements ICastOutputSink {
  readonly name = 'osc-udp';
  enabled: boolean;
  private readonly host: string;
  private readonly port: number;
  private readonly injectedSend: ((packet: Buffer, port: number, host: string) => void) | undefined;
  private socket: Socket | null = null;

  constructor(options: OscSinkOptions = {}) {
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? 9000;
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
    const packets = buildOscPacketsForFrame(frame);
    for (const packet of packets) {
      if (this.injectedSend) {
        this.injectedSend(packet, this.port, this.host);
      } else {
        this.getSocket().send(packet, this.port, this.host);
      }
    }
  }

  close(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
