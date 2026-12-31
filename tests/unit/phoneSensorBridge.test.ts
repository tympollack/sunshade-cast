import { describe, expect, it } from 'vitest';
import { decodeOpenCastNdjsonLine, openCastFrameSchema } from '@digitalcanopy/cast-core';
import { buildPhoneOpenCastFrame, eulerDegreesToQuaternion } from '@cast-web/lib/phoneSensorBridge';

describe('phone sensor bridge and firmware starter wire compliance', () => {
  it('converts browser Euler angles into a normalized right-handed Y-up quaternion', () => {
    const q = eulerDegreesToQuaternion(90, 0, 0);
    expect(Math.hypot(q[0], q[1], q[2], q[3])).toBeCloseTo(1, 6);
    expect(q[2]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(q[3]).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it('builds validated OpenCastFrame v1 packets from smartphone motion readings', () => {
    const frame = buildPhoneOpenCastFrame({
      deviceId: 'phone-01',
      timestampMs: 420.6,
      alphaDeg: 0,
      betaDeg: 45,
      gammaDeg: 0,
      accelXMs2: 9.80665,
      accelYMs2: 0,
      accelZMs2: -9.80665,
      rotAlphaDegSec: 180,
      rotBetaDegSec: 0,
      rotGammaDegSec: 90,
      analog: [1.4, -0.2],
      triggers: ['tap_head'],
    });
    expect(openCastFrameSchema.parse(frame)).toEqual(frame);
    expect(frame.t).toBe(421);
    expect(frame.a?.[0]).toBeCloseTo(1, 5);
    expect(frame.a?.[2]).toBeCloseTo(-1, 5);
    expect(frame.w?.[2]).toBeCloseTo(Math.PI, 5);
    expect(frame.analog).toEqual([1, 0]);
    expect(frame.triggers).toEqual(['tap_head']);
  });

  it('validates NDJSON lines matching Arduino and MicroPython starter output formats', () => {
    const arduinoLine =
      '{"v":1,"id":"dev-0001","t":1200,"q":[0.0000,0.0000,0.0000,1.0000],"w":[0.000,0.000,0.000],"a":[0.000,0.000,0.000],"analog":[0.512],"triggers":["btn_1"]}';
    const microPythonLine =
      '{"v": 1, "id": "dev-0002", "t": 200, "q": [0.0, 0.0, 0.0, 1.0], "w": [0.0, 0.0, 0.0], "a": [0.0, 0.0, 0.0], "analog": [0.25]}';

    expect(decodeOpenCastNdjsonLine(arduinoLine).ok).toBe(true);
    expect(decodeOpenCastNdjsonLine(microPythonLine).ok).toBe(true);
  });
});
