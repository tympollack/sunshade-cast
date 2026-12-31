import { normalizeQuaternion, type OpenCastFrame, type Quat4, type Vec3 } from '../openCastProtocol.js';

export type XrCoordinateSpace = 'openxr' | 'unity';

export interface VrPoseMapperOptions {
  targetSpace?: XrCoordinateSpace;
  calibrationOffset?: Quat4;
  recenterTriggerName?: string;
}

export interface MappedVrPose {
  space: XrCoordinateSpace;
  quaternion: Quat4;
  eulerDegrees: Vec3;
  angularVelocity: Vec3 | null;
  linearAcceleration: Vec3 | null;
  tared: boolean;
}

export function normalizeQuat(q: Quat4): Quat4 {
  return normalizeQuaternion(q);
}

export function conjugateQuat(q: Quat4): Quat4 {
  return [-q[0], -q[1], -q[2], q[3]];
}

export function multiplyQuat(a: Quat4, b: Quat4): Quat4 {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return normalizeQuat([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]);
}

export function rotateVectorByQuat(v: Vec3, q: Quat4): Vec3 {
  const qv: Quat4 = [v[0], v[1], v[2], 0];
  const rotated = multiplyQuat(multiplyQuat(q, qv), conjugateQuat(q));
  return [rotated[0], rotated[1], rotated[2]];
}

/**
 * Converts a quaternion between right-handed Y-up (OpenXR / WebXR / Open Cast v1)
 * and left-handed Y-up (Unity / VRChat). Self-inverse and composition-preserving.
 */
export function convertQuaternionHandedness(q: Quat4): Quat4 {
  const unit = normalizeQuat(q);
  return [-unit[0], -unit[1], unit[2], unit[3]];
}

/**
 * Converts a unit quaternion to intrinsic Euler angles `[pitchX, yawY, rollZ]` in degrees
 * suitable for VRChat / OpenVR OSC tracker rotation messages.
 */
export function quaternionToEulerDegrees(q: Quat4): Vec3 {
  const [x, y, z, w] = normalizeQuat(q);
  const radToDeg = 180 / Math.PI;

  const sinr = 2 * (w * x + y * z);
  const cosr = 1 - 2 * (x * x + y * y);
  const pitchX = Math.atan2(sinr, cosr) * radToDeg;

  const sinp = 2 * (w * y - z * x);
  const yawY = (Math.abs(sinp) >= 1 ? Math.sign(sinp) * (Math.PI / 2) : Math.asin(sinp)) * radToDeg;

  const siny = 2 * (w * z + x * y);
  const cosy = 1 - 2 * (y * y + z * z);
  const rollZ = Math.atan2(siny, cosy) * radToDeg;

  return [pitchX, yawY, rollZ];
}

/**
 * Quaternion-space pose mapper that handles drift recentering (tare) and
 * calibration offsets without gimbal-lock artifacts at ±90° pitch poles.
 */
export class VrPoseMapper {
  private readonly targetSpace: XrCoordinateSpace;
  private readonly calibrationOffset: Quat4;
  private readonly recenterTriggerName: string;
  private tareInverse: Quat4 = [0, 0, 0, 1];
  private hasTare = false;

  constructor(options: VrPoseMapperOptions = {}) {
    this.targetSpace = options.targetSpace ?? 'openxr';
    this.calibrationOffset = options.calibrationOffset ? normalizeQuat(options.calibrationOffset) : [0, 0, 0, 1];
    this.recenterTriggerName = options.recenterTriggerName ?? 'recenter';
  }

  recenter(rawQuat: Quat4): void {
    this.tareInverse = conjugateQuat(normalizeQuat(rawQuat));
    this.hasTare = true;
  }

  clearRecenter(): void {
    this.tareInverse = [0, 0, 0, 1];
    this.hasTare = false;
  }

  mapFrame(frame: OpenCastFrame): MappedVrPose {
    const rawQ: Quat4 = frame.q ? normalizeQuat(frame.q) : [0, 0, 0, 1];

    if (frame.triggers?.includes(this.recenterTriggerName)) {
      this.recenter(rawQ);
    }

    const taredQ = multiplyQuat(this.tareInverse, rawQ);
    const calibratedQ = multiplyQuat(taredQ, this.calibrationOffset);
    const finalQ = this.targetSpace === 'unity' ? convertQuaternionHandedness(calibratedQ) : calibratedQ;

    return {
      space: this.targetSpace,
      quaternion: finalQ,
      eulerDegrees: quaternionToEulerDegrees(finalQ),
      angularVelocity: frame.w ? [frame.w[0], frame.w[1], frame.w[2]] : null,
      linearAcceleration: frame.a ? [frame.a[0], frame.a[1], frame.a[2]] : null,
      tared: this.hasTare,
    };
  }
}
