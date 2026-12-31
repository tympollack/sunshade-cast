import {
  normalizeQuaternion,
  openCastFrameSchema,
  type OpenCastFrame,
  type Quat4,
  type Vec3,
} from '@digitalcanopy/cast-core';

export const OPEN_CAST_BROADCAST_CHANNEL = 'sunshade-cast:open-cast-frames';
const DEG_TO_RAD = Math.PI / 180;
const GRAVITY_MS2 = 9.80665;

export interface PhoneSensorSample {
  deviceId: string;
  timestampMs: number;
  alphaDeg?: number | null;
  betaDeg?: number | null;
  gammaDeg?: number | null;
  accelXMs2?: number | null;
  accelYMs2?: number | null;
  accelZMs2?: number | null;
  rotAlphaDegSec?: number | null;
  rotBetaDegSec?: number | null;
  rotGammaDegSec?: number | null;
  analog?: number[];
  triggers?: string[];
}

export interface OpenCastBroadcastEnvelope {
  arenaSlug: string;
  frame: OpenCastFrame;
}

/**
 * Converts browser DeviceOrientationEvent Z-X'-Y'' Euler angles (degrees)
 * into a right-handed Y-up unit quaternion `[x, y, z, w]`.
 */
export function eulerDegreesToQuaternion(alphaDeg: number, betaDeg: number, gammaDeg: number): Quat4 {
  const z = (alphaDeg || 0) * DEG_TO_RAD;
  const x = (betaDeg || 0) * DEG_TO_RAD;
  const y = (gammaDeg || 0) * DEG_TO_RAD;

  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);

  // Intrinsic Z-X'-Y'' rotation order matching W3C DeviceOrientationEvent
  const qx = s1 * c2 * c3 - c1 * s2 * s3;
  const qy = c1 * s2 * c3 + s1 * c2 * s3;
  const qz = c1 * c2 * s3 + s1 * s2 * c3;
  const qw = c1 * c2 * c3 - s1 * s2 * s3;

  return normalizeQuaternion([qx, qy, qz, qw]);
}

/**
 * Converts smartphone DeviceOrientation / DeviceMotion readings into a
 * validated `OpenCastFrame` v1 packet.
 */
export function buildPhoneOpenCastFrame(sample: PhoneSensorSample): OpenCastFrame {
  const frame: OpenCastFrame = {
    v: 1,
    id: sample.deviceId.trim() || 'phone-01',
    t: Math.max(0, Math.round(sample.timestampMs)),
  };

  const hasOrientation =
    typeof sample.alphaDeg === 'number' ||
    typeof sample.betaDeg === 'number' ||
    typeof sample.gammaDeg === 'number';
  if (hasOrientation) {
    frame.q = eulerDegreesToQuaternion(sample.alphaDeg ?? 0, sample.betaDeg ?? 0, sample.gammaDeg ?? 0);
  }

  const hasGyro =
    typeof sample.rotAlphaDegSec === 'number' ||
    typeof sample.rotBetaDegSec === 'number' ||
    typeof sample.rotGammaDegSec === 'number';
  if (hasGyro) {
    const w: Vec3 = [
      (sample.rotBetaDegSec ?? 0) * DEG_TO_RAD,
      (sample.rotGammaDegSec ?? 0) * DEG_TO_RAD,
      (sample.rotAlphaDegSec ?? 0) * DEG_TO_RAD,
    ];
    frame.w = w;
  }

  const hasAccel =
    typeof sample.accelXMs2 === 'number' ||
    typeof sample.accelYMs2 === 'number' ||
    typeof sample.accelZMs2 === 'number';
  if (hasAccel) {
    const a: Vec3 = [
      (sample.accelXMs2 ?? 0) / GRAVITY_MS2,
      (sample.accelYMs2 ?? 0) / GRAVITY_MS2,
      (sample.accelZMs2 ?? 0) / GRAVITY_MS2,
    ];
    frame.a = a;
  }

  if (sample.analog && sample.analog.length > 0) {
    frame.analog = sample.analog.slice(0, 8).map((v) => Math.max(0, Math.min(1, v)));
  }

  if (sample.triggers && sample.triggers.length > 0) {
    frame.triggers = sample.triggers.slice(0, 16);
  }

  return openCastFrameSchema.parse(frame);
}
