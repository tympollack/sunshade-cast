import {
  VrPoseMapper,
  type ICastOutputSink,
  type OpenCastFrame,
  type Quat4,
  type Vec3,
} from '@digitalcanopy/cast-core';

export interface WebXrControllerState {
  connected: boolean;
  deviceId: string | null;
  timestampMs: number;
  pose: {
    quaternion: Quat4;
    angularVelocity: Vec3 | null;
    linearAcceleration: Vec3 | null;
    tared: boolean;
  };
  axes: number[];
  buttons: Record<string, boolean>;
}

export type WebXrStateListener = (state: WebXrControllerState) => void;

/**
 * Lightweight browser adapter exposing incoming Open Cast v1 frames as a
 * tracked WebXR / Three.js virtual prop with button & axis state.
 */
export class WebXrControllerAdapter implements ICastOutputSink {
  readonly name = 'webxr-controller';
  enabled: boolean;
  private readonly poseMapper: VrPoseMapper;
  private readonly listeners = new Set<WebXrStateListener>();
  private lastRawQuat: Quat4 = [0, 0, 0, 1];
  private state: WebXrControllerState = {
    connected: false,
    deviceId: null,
    timestampMs: 0,
    pose: {
      quaternion: [0, 0, 0, 1],
      angularVelocity: null,
      linearAcceleration: null,
      tared: false,
    },
    axes: [],
    buttons: {},
  };

  constructor(options: { enabled?: boolean; poseMapper?: VrPoseMapper } = {}) {
    this.enabled = options.enabled ?? true;
    this.poseMapper = options.poseMapper ?? new VrPoseMapper({ targetSpace: 'openxr' });
  }

  getState(): WebXrControllerState {
    return this.state;
  }

  recenter(): void {
    this.poseMapper.recenter(this.lastRawQuat);
  }

  subscribe(listener: WebXrStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  send(frame: OpenCastFrame): void {
    if (!this.enabled) return;
    if (frame.q) this.lastRawQuat = frame.q;
    const mapped = this.poseMapper.mapFrame(frame);

    const buttons: Record<string, boolean> = {};
    if (frame.triggers) {
      for (const trig of frame.triggers) {
        buttons[trig] = true;
      }
    }

    this.state = {
      connected: true,
      deviceId: frame.id,
      timestampMs: frame.t,
      pose: {
        quaternion: mapped.quaternion,
        angularVelocity: mapped.angularVelocity,
        linearAcceleration: mapped.linearAcceleration,
        tared: mapped.tared,
      },
      axes: frame.analog ? [...frame.analog] : [],
      buttons,
    };

    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  close(): void {
    this.listeners.clear();
  }
}
