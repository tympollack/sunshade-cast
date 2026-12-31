import { createSocket, type Socket } from 'node:dgram';
import { VrPoseMapper, type ICastOutputSink, type OpenCastFrame, type Vec3 } from '@digitalcanopy/cast-core';
import { encodeOscMessage, sanitizeOscSegment } from './oscSink.js';

export interface VrOscTrackerSinkOptions {
  host?: string;
  port?: number;
  trackerIndex?: number;
  enabled?: boolean;
  poseMapper?: VrPoseMapper;
  sendPacket?: (packet: Buffer, port: number, host: string) => void;
  positionProvider?: (frame: OpenCastFrame) => Vec3 | null;
}

/**
 * VRChat / OpenVR-compatible OSC tracker & avatar parameter sink.
 * Uses left-handed Unity Y-up coordinates by default.
 */
export class VrOscTrackerSink implements ICastOutputSink {
  readonly name = 'vr-osc-tracker';
  enabled: boolean;
  private readonly host: string;
  private readonly port: number;
  private readonly trackerIndex: number;
  private readonly poseMapper: VrPoseMapper;
  private readonly injectedSend: ((packet: Buffer, port: number, host: string) => void) | undefined;
  private readonly positionProvider: ((frame: OpenCastFrame) => Vec3 | null) | undefined;
  private socket: Socket | null = null;

  constructor(options: VrOscTrackerSinkOptions = {}) {
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port ?? 9000;
    this.trackerIndex = Math.max(1, Math.min(8, Math.floor(options.trackerIndex ?? 1)));
    this.enabled = options.enabled ?? false;
    this.poseMapper = options.poseMapper ?? new VrPoseMapper({ targetSpace: 'unity' });
    this.injectedSend = options.sendPacket;
    this.positionProvider = options.positionProvider;
  }

  private emit(packet: Buffer): void {
    if (this.injectedSend) {
      this.injectedSend(packet, this.port, this.host);
      return;
    }
    if (!this.socket) {
      this.socket = createSocket('udp4');
      this.socket.unref?.();
    }
    this.socket.send(packet, this.port, this.host);
  }

  send(frame: OpenCastFrame): void {
    if (!this.enabled) return;
    const pose = this.poseMapper.mapFrame(frame);
    const [rx, ry, rz] = pose.eulerDegrees;
    this.emit(encodeOscMessage(`/tracking/trackers/${this.trackerIndex}/rotation`, [rx, ry, rz]));

    const position = this.positionProvider?.(frame);
    if (position) {
      this.emit(encodeOscMessage(`/tracking/trackers/${this.trackerIndex}/position`, [position[0], position[1], position[2]]));
    }

    const speed = pose.angularVelocity ? Math.hypot(pose.angularVelocity[0], pose.angularVelocity[1], pose.angularVelocity[2]) : 0;
    this.emit(encodeOscMessage('/avatar/parameters/cast_omega_mag', [speed]));

    if (frame.analog) {
      for (let i = 0; i < frame.analog.length; i += 1) {
        const val = frame.analog[i];
        if (val !== undefined) {
          this.emit(encodeOscMessage(`/avatar/parameters/cast_analog_${i}`, [val]));
        }
      }
    }

    if (frame.triggers) {
      for (const trig of frame.triggers) {
        this.emit(encodeOscMessage(`/avatar/parameters/cast_trig_${sanitizeOscSegment(trig)}`, [{ type: 'i', value: 1 }]));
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
