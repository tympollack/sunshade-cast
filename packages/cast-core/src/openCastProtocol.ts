import { z } from 'zod';

export type Vec3 = [number, number, number];
export type Quat4 = [number, number, number, number];

export const OPEN_CAST_BINARY_FRAME_BYTES = 32;
export const OPEN_CAST_BINARY_MAGIC = 0xca;
export const OPEN_CAST_PROTOCOL_VERSION = 1;

export const OPEN_CAST_TRIGGER_BITS = [
  'plant',
  'tap_head',
  'tap_base',
  'btn_1',
  'btn_2',
  'nfc_read',
  'recenter',
  'custom',
] as const;

const FLAG_HAS_Q = 1 << 0;
const FLAG_HAS_W = 1 << 1;
const FLAG_HAS_A = 1 << 2;
const FLAG_HAS_ANALOG_0 = 1 << 3;
const FLAG_HAS_ANALOG_1 = 1 << 4;
const FLAG_HAS_TRIGGERS = 1 << 5;

const QUAT_SCALE = 32767;
const VEC_SCALE = 1000;
const MAX_SCALED_VEC = 32.767;

export const openCastQuaternionSchema = z
  .tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()])
  .refine((q) => Math.hypot(q[0], q[1], q[2], q[3]) > 1e-6, {
    message: 'Quaternion must have non-zero norm.',
  });

export const openCastVec3Schema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

export const openCastFrameSchema = z.object({
  v: z.literal(1),
  id: z.string().min(1).max(64),
  t: z.number().finite().nonnegative(),
  q: openCastQuaternionSchema.optional(),
  w: openCastVec3Schema.optional(),
  a: openCastVec3Schema.optional(),
  analog: z.array(z.number().finite().min(0).max(1)).max(8).optional(),
  triggers: z.array(z.string().min(1).max(32)).max(16).optional(),
});

export type OpenCastFrame = z.infer<typeof openCastFrameSchema>;

export type OpenCastDecodeResult =
  | { ok: true; frame: OpenCastFrame }
  | { ok: false; error: string };

/**
 * Returns the exact unit-length quaternion `[x, y, z, w]`.
 */
export function normalizeQuaternion(q: Quat4): Quat4 {
  const norm = Math.hypot(q[0], q[1], q[2], q[3]);
  if (norm <= 1e-8) return [0, 0, 0, 1];
  return [q[0] / norm, q[1] / norm, q[2] / norm, q[3] / norm];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function computeDeviceShortId(deviceId: string): number {
  const hexMatch = /^dev-([0-9a-fA-F]{4})$/.exec(deviceId);
  if (hexMatch?.[1]) return Number.parseInt(hexMatch[1], 16) & 0xffff;
  let hash = 0x811c9dc5;
  for (let i = 0; i < deviceId.length; i += 1) {
    hash ^= deviceId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash & 0xffff;
}

function formatShortDeviceId(shortId: number): string {
  return `dev-${(shortId & 0xffff).toString(16).padStart(4, '0')}`;
}

/**
 * Validates and serializes an `OpenCastFrame` v1 into a single NDJSON line.
 */
export function encodeOpenCastNdjson(frame: OpenCastFrame): string {
  const validated = openCastFrameSchema.parse(frame);
  return `${JSON.stringify(validated)}\n`;
}

/**
 * Safely decodes a single NDJSON line into a validated `OpenCastFrame` v1.
 * Never throws on malformed JSON or schema violations.
 */
export function decodeOpenCastNdjsonLine(line: string): OpenCastDecodeResult {
  const trimmed = line.trim();
  if (!trimmed) return { ok: false, error: 'Empty NDJSON line.' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Malformed JSON.' };
  }
  const result = openCastFrameSchema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    return { ok: false, error: issue ? `${issue.path.join('.') || 'frame'}: ${issue.message}` : 'Schema validation failed.' };
  }
  return { ok: true, frame: result.data };
}

/**
 * Parses a multi-line NDJSON chunk, collecting valid frames and per-line errors.
 */
export function decodeOpenCastNdjsonStream(chunk: string): {
  frames: OpenCastFrame[];
  errors: Array<{ line: number; error: string }>;
} {
  const frames: OpenCastFrame[] = [];
  const errors: Array<{ line: number; error: string }> = [];
  const lines = chunk.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? '';
    if (!raw.trim()) continue;
    const decoded = decodeOpenCastNdjsonLine(raw);
    if (decoded.ok) frames.push(decoded.frame);
    else errors.push({ line: i + 1, error: decoded.error });
  }
  return { frames, errors };
}

/**
 * Encodes an `OpenCastFrame` v1 into a compact 32-byte little-endian binary frame
 * suited for high-rate BLE GATT notify or LoRa transports.
 */
export function encodeOpenCastBinary(frame: OpenCastFrame): Uint8Array {
  const validated = openCastFrameSchema.parse(frame);
  const buffer = new ArrayBuffer(OPEN_CAST_BINARY_FRAME_BYTES);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  let flags = 0;
  if (validated.q) flags |= FLAG_HAS_Q;
  if (validated.w) flags |= FLAG_HAS_W;
  if (validated.a) flags |= FLAG_HAS_A;
  if (validated.analog && validated.analog.length >= 1) flags |= FLAG_HAS_ANALOG_0;
  if (validated.analog && validated.analog.length >= 2) flags |= FLAG_HAS_ANALOG_1;

  let triggerMask = 0;
  if (validated.triggers && validated.triggers.length > 0) {
    flags |= FLAG_HAS_TRIGGERS;
    for (const trig of validated.triggers) {
      const bitIndex = OPEN_CAST_TRIGGER_BITS.indexOf(trig as (typeof OPEN_CAST_TRIGGER_BITS)[number]);
      if (bitIndex >= 0) triggerMask |= 1 << bitIndex;
    }
  }

  view.setUint8(0, OPEN_CAST_BINARY_MAGIC);
  view.setUint8(1, OPEN_CAST_PROTOCOL_VERSION);
  view.setUint16(2, computeDeviceShortId(validated.id), true);
  view.setUint8(4, flags);
  view.setUint8(5, triggerMask);
  view.setUint32(6, Math.round(validated.t) >>> 0, true);

  if (validated.q) {
    const unit = normalizeQuaternion(validated.q);
    for (let i = 0; i < 4; i += 1) {
      view.setInt16(10 + i * 2, Math.round(clamp(unit[i] ?? 0, -1, 1) * QUAT_SCALE), true);
    }
  }

  if (validated.w) {
    for (let i = 0; i < 3; i += 1) {
      view.setInt16(18 + i * 2, Math.round(clamp(validated.w[i] ?? 0, -MAX_SCALED_VEC, MAX_SCALED_VEC) * VEC_SCALE), true);
    }
  }

  if (validated.a) {
    for (let i = 0; i < 3; i += 1) {
      view.setInt16(24 + i * 2, Math.round(clamp(validated.a[i] ?? 0, -MAX_SCALED_VEC, MAX_SCALED_VEC) * VEC_SCALE), true);
    }
  }

  if (validated.analog) {
    if (validated.analog[0] !== undefined) view.setUint8(30, Math.round(clamp(validated.analog[0], 0, 1) * 255));
    if (validated.analog[1] !== undefined) view.setUint8(31, Math.round(clamp(validated.analog[1], 0, 1) * 255));
  }

  return bytes;
}

/**
 * Decodes a 32-byte little-endian binary Open Cast v1 frame.
 */
export function decodeOpenCastBinary(
  bytes: Uint8Array,
  options: { resolveDeviceId?: (shortId: number) => string } = {},
): OpenCastDecodeResult {
  if (bytes.byteLength < OPEN_CAST_BINARY_FRAME_BYTES) {
    return { ok: false, error: `Binary frame too short: expected ${OPEN_CAST_BINARY_FRAME_BYTES} bytes, got ${bytes.byteLength}.` };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, OPEN_CAST_BINARY_FRAME_BYTES);
  const magic = view.getUint8(0);
  if (magic !== OPEN_CAST_BINARY_MAGIC) {
    return { ok: false, error: `Invalid binary magic: 0x${magic.toString(16)}.` };
  }
  const version = view.getUint8(1);
  if (version !== OPEN_CAST_PROTOCOL_VERSION) {
    return { ok: false, error: `Unsupported protocol version: ${version}.` };
  }

  const shortId = view.getUint16(2, true);
  const flags = view.getUint8(4);
  const triggerMask = view.getUint8(5);
  const timestamp = view.getUint32(6, true);
  const id = options.resolveDeviceId ? options.resolveDeviceId(shortId) : formatShortDeviceId(shortId);

  const frame: OpenCastFrame = {
    v: 1,
    id,
    t: timestamp,
  };

  if (flags & FLAG_HAS_Q) {
    const rawQ: Quat4 = [
      view.getInt16(10, true) / QUAT_SCALE,
      view.getInt16(12, true) / QUAT_SCALE,
      view.getInt16(14, true) / QUAT_SCALE,
      view.getInt16(16, true) / QUAT_SCALE,
    ];
    if (Math.hypot(rawQ[0], rawQ[1], rawQ[2], rawQ[3]) > 1e-6) {
      frame.q = normalizeQuaternion(rawQ);
    }
  }

  if (flags & FLAG_HAS_W) {
    frame.w = [
      view.getInt16(18, true) / VEC_SCALE,
      view.getInt16(20, true) / VEC_SCALE,
      view.getInt16(22, true) / VEC_SCALE,
    ];
  }

  if (flags & FLAG_HAS_A) {
    frame.a = [
      view.getInt16(24, true) / VEC_SCALE,
      view.getInt16(26, true) / VEC_SCALE,
      view.getInt16(28, true) / VEC_SCALE,
    ];
  }

  if (flags & (FLAG_HAS_ANALOG_0 | FLAG_HAS_ANALOG_1)) {
    const analog: number[] = [];
    if (flags & FLAG_HAS_ANALOG_0) analog.push(view.getUint8(30) / 255);
    if (flags & FLAG_HAS_ANALOG_1) analog.push(view.getUint8(31) / 255);
    frame.analog = analog;
  }

  if (flags & FLAG_HAS_TRIGGERS) {
    const triggers: string[] = [];
    for (let bit = 0; bit < OPEN_CAST_TRIGGER_BITS.length; bit += 1) {
      if (triggerMask & (1 << bit)) {
        const name = OPEN_CAST_TRIGGER_BITS[bit];
        if (name) triggers.push(name);
      }
    }
    if (triggers.length > 0) frame.triggers = triggers;
  }

  const parsed = openCastFrameSchema.safeParse(frame);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Decoded binary frame failed schema validation.' };
  }
  return { ok: true, frame: parsed.data };
}
