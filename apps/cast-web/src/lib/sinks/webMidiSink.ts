import type { ICastOutputSink, OpenCastFrame, Quat4 } from '@digitalcanopy/cast-core';

export interface MidiOutputLike {
  send(data: number[] | Uint8Array): void;
}

export interface WebMidiSinkOptions {
  output?: MidiOutputLike;
  channel?: number;
  enabled?: boolean;
  pitchCc?: number;
  rollCc?: number;
  yawCc?: number;
  impactCc?: number;
  analogBaseCc?: number;
  impactNoteThresholdG?: number;
  triggerNoteMap?: Record<string, number>;
}

/**
 * Clamps any numeric input strictly to an integer MIDI value in `[0, 127]`.
 */
export function clampMidiByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(127, Math.round(value)));
}

function normalizeUnitToMidi(value: number): number {
  return clampMidiByte(value * 127);
}

function quatToNormalizedEuler(q: Quat4): { pitch: number; roll: number; yaw: number } {
  const [x, y, z, w] = q;
  // Pitch (X), Yaw (Y), Roll (Z) normalized to [0, 1]
  const sinr = 2 * (w * x + y * z);
  const cosr = 1 - 2 * (x * x + y * y);
  const roll = Math.atan2(sinr, cosr);

  const sinp = 2 * (w * y - z * x);
  const pitch = Math.abs(sinp) >= 1 ? Math.sign(sinp) * (Math.PI / 2) : Math.asin(sinp);

  const siny = 2 * (w * z + x * y);
  const cosy = 1 - 2 * (y * y + z * z);
  const yaw = Math.atan2(siny, cosy);

  return {
    pitch: (pitch + Math.PI / 2) / Math.PI,
    roll: (roll + Math.PI) / (2 * Math.PI),
    yaw: (yaw + Math.PI) / (2 * Math.PI),
  };
}

/**
 * Browser WebMIDI adapter mapping Open Cast v1 orientation, analog channels,
 * impact G, and triggers to MIDI CC and Note On/Off messages.
 */
export class WebMidiOutputSink implements ICastOutputSink {
  readonly name = 'webmidi';
  enabled: boolean;
  private output: MidiOutputLike | null;
  private readonly channel: number;
  private readonly pitchCc: number;
  private readonly rollCc: number;
  private readonly yawCc: number;
  private readonly impactCc: number;
  private readonly analogBaseCc: number;
  private readonly impactNoteThresholdG: number;
  private readonly triggerNoteMap: Record<string, number>;
  private readonly activeNotes = new Set<number>();

  constructor(options: WebMidiSinkOptions = {}) {
    this.output = options.output ?? null;
    this.channel = Math.max(0, Math.min(15, Math.floor(options.channel ?? 0)));
    this.enabled = options.enabled ?? false;
    this.pitchCc = clampMidiByte(options.pitchCc ?? 20);
    this.rollCc = clampMidiByte(options.rollCc ?? 21);
    this.yawCc = clampMidiByte(options.yawCc ?? 22);
    this.impactCc = clampMidiByte(options.impactCc ?? 23);
    this.analogBaseCc = clampMidiByte(options.analogBaseCc ?? 1);
    this.impactNoteThresholdG = options.impactNoteThresholdG ?? 2.5;
    this.triggerNoteMap = options.triggerNoteMap ?? {
      plant: 36,
      tap_head: 38,
      tap_base: 40,
      btn_1: 60,
      nfc_read: 64,
    };
  }

  setOutput(output: MidiOutputLike | null): void {
    this.output = output;
  }

  private emitCc(cc: number, value: number): void {
    this.output?.send([0xb0 | this.channel, clampMidiByte(cc), clampMidiByte(value)]);
  }

  private emitNoteOn(note: number, velocity: number): void {
    const safeNote = clampMidiByte(note);
    this.output?.send([0x90 | this.channel, safeNote, clampMidiByte(velocity)]);
    this.activeNotes.add(safeNote);
  }

  private emitNoteOff(note: number): void {
    const safeNote = clampMidiByte(note);
    this.output?.send([0x80 | this.channel, safeNote, 0]);
    this.activeNotes.delete(safeNote);
  }

  send(frame: OpenCastFrame): void {
    if (!this.enabled || !this.output) return;

    if (frame.q) {
      const euler = quatToNormalizedEuler(frame.q);
      this.emitCc(this.pitchCc, normalizeUnitToMidi(euler.pitch));
      this.emitCc(this.rollCc, normalizeUnitToMidi(euler.roll));
      this.emitCc(this.yawCc, normalizeUnitToMidi(euler.yaw));
    }

    if (frame.analog) {
      for (let i = 0; i < frame.analog.length; i += 1) {
        const val = frame.analog[i];
        if (val !== undefined) {
          this.emitCc(this.analogBaseCc + i, normalizeUnitToMidi(val));
        }
      }
    }

    if (frame.a) {
      const impactG = Math.hypot(frame.a[0], frame.a[1], frame.a[2]);
      this.emitCc(this.impactCc, normalizeUnitToMidi(impactG / 8));
      const impactNote = 48;
      if (impactG >= this.impactNoteThresholdG && !this.activeNotes.has(impactNote)) {
        this.emitNoteOn(impactNote, normalizeUnitToMidi(impactG / 8));
      } else if (impactG < this.impactNoteThresholdG && this.activeNotes.has(impactNote)) {
        this.emitNoteOff(impactNote);
      }
    }

    if (frame.triggers) {
      for (const trig of frame.triggers) {
        const note = this.triggerNoteMap[trig];
        if (note !== undefined) {
          this.emitNoteOn(note, 110);
          this.emitNoteOff(note);
        }
      }
    }
  }

  close(): void {
    for (const note of [...this.activeNotes]) {
      this.emitNoteOff(note);
    }
  }
}
