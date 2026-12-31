import { describe, expect, it, vi } from 'vitest';
import {
  VrPoseMapper,
  convertQuaternionHandedness,
  multiplyQuat,
  normalizeQuat,
  type OpenCastFrame,
  type Quat4,
} from '@digitalcanopy/cast-core';
import { VrOscTrackerSink } from '../../apps/rtmp-relay/src/sinks/vrOscTrackerSink';
import { WebXrControllerAdapter } from '@cast-web/lib/sinks/webXrControllerAdapter';

function expectQuatClose(actual: Quat4, expected: Quat4, digits = 5): void {
  const dot = actual[0] * expected[0] + actual[1] * expected[1] + actual[2] * expected[2] + actual[3] * expected[3];
  const sign = dot < 0 ? -1 : 1;
  expect(actual[0] * sign).toBeCloseTo(expected[0], digits);
  expect(actual[1] * sign).toBeCloseTo(expected[1], digits);
  expect(actual[2] * sign).toBeCloseTo(expected[2], digits);
  expect(actual[3] * sign).toBeCloseTo(expected[3], digits);
}

describe('VR pose mapper, OSC tracker sink, and WebXR adapter', () => {
  it('converts quaternions between right-handed and left-handed Y-up as a composition-preserving involution', () => {
    const a = normalizeQuat([0.2, 0.5, -0.3, 0.8]);
    const b = normalizeQuat([-0.4, 0.1, 0.6, 0.65]);

    // Involution: convert(convert(q)) == q
    expectQuatClose(convertQuaternionHandedness(convertQuaternionHandedness(a)), a);
    // Composition: convert(a * b) == convert(a) * convert(b)
    expectQuatClose(
      convertQuaternionHandedness(multiplyQuat(a, b)),
      multiplyQuat(convertQuaternionHandedness(a), convertQuaternionHandedness(b)),
    );
  });

  it('recenters at ±90° pitch poles in quaternion space with exact identity and zero gimbal-lock', () => {
    const mapper = new VrPoseMapper({ targetSpace: 'openxr' });
    const pitchPlus90: Quat4 = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
    const pitchMinus90: Quat4 = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];

    const polePlus = mapper.mapFrame({ v: 1, id: 'staff', t: 1, q: pitchPlus90, triggers: ['recenter'] });
    expect(polePlus.tared).toBe(true);
    expectQuatClose(polePlus.quaternion, [0, 0, 0, 1]);

    // Subsequent small roll rotation around pole remains smooth unit quaternion
    const smallRoll = normalizeQuat([0, 0, Math.sin(0.1), Math.cos(0.1)]);
    const afterPole = mapper.mapFrame({ v: 1, id: 'staff', t: 2, q: multiplyQuat(pitchPlus90, smallRoll) });
    expectQuatClose(afterPole.quaternion, smallRoll);

    mapper.recenter(pitchMinus90);
    const poleMinus = mapper.mapFrame({ v: 1, id: 'staff', t: 3, q: pitchMinus90 });
    expectQuatClose(poleMinus.quaternion, [0, 0, 0, 1]);
  });

  it('emits VRChat/OpenVR OSC tracker rotation and avatar parameter messages', () => {
    const packets: Buffer[] = [];
    const sink = new VrOscTrackerSink({
      trackerIndex: 3,
      enabled: true,
      sendPacket: (p) => packets.push(p),
    });

    const frame: OpenCastFrame = {
      v: 1,
      id: 'wand-1',
      t: 100,
      q: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
      w: [0, 2, 0],
      analog: [0.75],
      triggers: ['btn_1'],
    };
    sink.send(frame);

    const addresses = packets.map((p) => {
      const end = p.indexOf(0);
      return p.subarray(0, end === -1 ? p.length : end).toString('utf8');
    });
    expect(addresses).toContain('/tracking/trackers/3/rotation');
    expect(addresses).toContain('/avatar/parameters/cast_omega_mag');
    expect(addresses).toContain('/avatar/parameters/cast_analog_0');
    expect(addresses).toContain('/avatar/parameters/cast_trig_btn_1');
  });

  it('updates WebXR controller adapter state, axes, buttons, and supports manual recenter', () => {
    const adapter = new WebXrControllerAdapter();
    const listener = vi.fn();
    const unsubscribe = adapter.subscribe(listener);

    const tilted: Quat4 = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
    adapter.send({ v: 1, id: 'prop-1', t: 42, q: tilted, analog: [0.25, 0.8], triggers: ['plant'] });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(adapter.getState().connected).toBe(true);
    expect(adapter.getState().axes).toEqual([0.25, 0.8]);
    expect(adapter.getState().buttons.plant).toBe(true);

    adapter.recenter();
    adapter.send({ v: 1, id: 'prop-1', t: 43, q: tilted });
    expectQuatClose(adapter.getState().pose.quaternion, [0, 0, 0, 1]);
    expect(adapter.getState().pose.tared).toBe(true);

    unsubscribe();
    adapter.send({ v: 1, id: 'prop-1', t: 44, q: tilted });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
