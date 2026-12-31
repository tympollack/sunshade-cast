import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { createLogger, scrubFfmpegStderr, scrubRtmpSecrets, type CastLogger } from '@digitalcanopy/cast-core';

export interface RelayTarget {
  channelId: string;
  slug: string;
  inputUrl?: string;
  outputUrl: string;
  mode?: 'live' | 'slate';
}

export interface RelayEncodingProfile {
  videoBitrateKbps: number;
  fps: number;
  keyframeIntervalSec: number;
  audioBitrateKbps: number;
  width: number;
  height: number;
  preset: string;
}

export const DEFAULT_ENCODING_PROFILE: RelayEncodingProfile = {
  videoBitrateKbps: 4500,
  fps: 30,
  keyframeIntervalSec: 2,
  audioBitrateKbps: 128,
  width: 1920,
  height: 1080,
  preset: 'veryfast',
};

export interface RelayTelemetry {
  activeStreams: number;
  relayUptimeSec: number;
  degradedChannels: string[];
}

export type RelayChannelStatus = 'live' | 'degraded' | 'offline';
export type RelayStopReason = 'removed' | 'replace' | 'shutdown' | 'manual';

export interface SpawnedRelayProcess {
  stdout: Readable;
  stderr: Readable;
  kill(signal?: NodeJS.Signals): boolean;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
}

export type SpawnRelayFn = (command: string, args: string[]) => SpawnedRelayProcess;

interface RelayProcessState {
  target: RelayTarget;
  child: SpawnedRelayProcess | null;
  attempts: number;
  stopping: boolean;
  reconnectTimer: NodeJS.Timeout | null;
  killTimer: NodeJS.Timeout | null;
  degraded: boolean;
  lastProgressAt: number;
  lastReportedStatus: RelayChannelStatus | null;
}

export interface RelayManagerOptions {
  ffmpegPath?: string;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  stallTimeoutMs?: number;
  watchdogIntervalMs?: number;
  killGraceMs?: number;
  encodingProfile?: Partial<RelayEncodingProfile>;
  logger?: CastLogger;
  now?: () => number;
  spawnProcess?: SpawnRelayFn;
  onStatusChange?: (channelId: string, status: RelayChannelStatus) => void | Promise<void>;
}

/**
 * Builds the Twitch-compliant CBR FFmpeg command line (2s keyframe interval, AAC audio).
 * Uses a lavfi fallback slate when no active match input URL is provided.
 */
export function buildFfmpegArgs(target: RelayTarget, profile: RelayEncodingProfile = DEFAULT_ENCODING_PROFILE): string[] {
  const gopSize = Math.max(1, Math.round(profile.fps * profile.keyframeIntervalSec));
  const useSlate = target.mode === 'slate' || !target.inputUrl?.trim();
  const inputArgs = useSlate
    ? [
        '-f',
        'lavfi',
        '-i',
        `color=c=#020617:s=${profile.width}x${profile.height}:r=${profile.fps}`,
        '-f',
        'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=44100',
      ]
    : ['-re', '-i', target.inputUrl!.trim()];

  return [
    '-hide_banner',
    '-loglevel',
    'warning',
    '-nostats',
    '-progress',
    'pipe:1',
    ...inputArgs,
    '-c:v',
    'libx264',
    '-preset',
    profile.preset,
    '-b:v',
    `${profile.videoBitrateKbps}k`,
    '-minrate',
    `${profile.videoBitrateKbps}k`,
    '-maxrate',
    `${profile.videoBitrateKbps}k`,
    '-bufsize',
    `${profile.videoBitrateKbps * 2}k`,
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(profile.fps),
    '-g',
    String(gopSize),
    '-keyint_min',
    String(gopSize),
    '-sc_threshold',
    '0',
    '-c:a',
    'aac',
    '-b:a',
    `${profile.audioBitrateKbps}k`,
    '-ar',
    '44100',
    '-f',
    'flv',
    target.outputUrl,
  ];
}

function defaultSpawnProcess(command: string, args: string[]): SpawnedRelayProcess {
  const child: ChildProcessByStdio<null, Readable, Readable> = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

export class RelayManager {
  private readonly states = new Map<string, RelayProcessState>();
  private readonly startedAt: number;
  private readonly ffmpegPath: string;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly stallTimeoutMs: number;
  private readonly watchdogIntervalMs: number;
  private readonly killGraceMs: number;
  private readonly encodingProfile: RelayEncodingProfile;
  private readonly logger: CastLogger;
  private readonly now: () => number;
  private readonly spawnProcess: SpawnRelayFn;
  private readonly onStatusChange: ((channelId: string, status: RelayChannelStatus) => void | Promise<void>) | undefined;
  private watchdogTimer: NodeJS.Timeout | null = null;

  constructor(options: RelayManagerOptions = {}) {
    this.now = options.now ?? Date.now;
    this.startedAt = this.now();
    this.ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
    this.baseBackoffMs = options.baseBackoffMs ?? 1_000;
    this.maxBackoffMs = options.maxBackoffMs ?? 30_000;
    this.stallTimeoutMs = options.stallTimeoutMs ?? 15_000;
    this.watchdogIntervalMs = options.watchdogIntervalMs ?? 5_000;
    this.killGraceMs = options.killGraceMs ?? 3_000;
    this.encodingProfile = { ...DEFAULT_ENCODING_PROFILE, ...options.encodingProfile };
    this.logger = options.logger ?? createLogger({ service: 'sunshade-cast-relay' });
    this.spawnProcess = options.spawnProcess ?? defaultSpawnProcess;
    this.onStatusChange = options.onStatusChange;
  }

  private ensureWatchdog(): void {
    if (this.watchdogTimer || this.watchdogIntervalMs <= 0) return;
    this.watchdogTimer = setInterval(() => this.checkStalledPipelines(), this.watchdogIntervalMs);
    this.watchdogTimer.unref?.();
  }

  private clearWatchdogIfIdle(): void {
    if (this.states.size === 0 && this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private reportStatus(state: RelayProcessState, status: RelayChannelStatus): void {
    if (state.lastReportedStatus === status) return;
    state.lastReportedStatus = status;
    if (!this.onStatusChange) return;
    try {
      const maybePromise = this.onStatusChange(state.target.channelId, status);
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
        void (maybePromise as Promise<void>).catch((error) => {
          this.logger.warn('channel status callback failed', {
            channelId: state.target.channelId,
            slug: state.target.slug,
            status,
            error,
          });
        });
      }
    } catch (error) {
      this.logger.warn('channel status callback threw', {
        channelId: state.target.channelId,
        slug: state.target.slug,
        status,
        error,
      });
    }
  }

  private terminateChild(state: RelayProcessState, child: SpawnedRelayProcess): void {
    if (state.killTimer) {
      clearTimeout(state.killTimer);
      state.killTimer = null;
    }
    child.kill('SIGTERM');
    if (this.killGraceMs > 0) {
      state.killTimer = setTimeout(() => {
        state.killTimer = null;
        if (state.child === child) {
          this.logger.warn('ffmpeg did not exit after SIGTERM; escalating to SIGKILL', {
            channelId: state.target.channelId,
            slug: state.target.slug,
          });
          child.kill('SIGKILL');
        }
      }, this.killGraceMs);
      state.killTimer.unref?.();
    }
  }

  checkStalledPipelines(): void {
    const currentTime = this.now();
    for (const state of this.states.values()) {
      if (state.stopping || !state.child) continue;
      if (currentTime - state.lastProgressAt >= this.stallTimeoutMs) {
        state.degraded = true;
        this.logger.warn('ffmpeg pipeline stalled; restarting', {
          channelId: state.target.channelId,
          slug: state.target.slug,
          idleMs: currentTime - state.lastProgressAt,
        });
        this.reportStatus(state, 'degraded');
        this.terminateChild(state, state.child);
      }
    }
  }

  syncTargets(targets: RelayTarget[]): void {
    const wanted = new Map(targets.map((target) => [target.channelId, target]));
    for (const [channelId, state] of this.states) {
      const next = wanted.get(channelId);
      if (!next) {
        // Channel became ineligible (e.g. archived/paused upstream); stop without overwriting its DB status.
        this.stopTarget(channelId, 'removed');
      } else if (
        next.inputUrl !== state.target.inputUrl ||
        next.outputUrl !== state.target.outputUrl ||
        next.mode !== state.target.mode
      ) {
        this.stopTarget(channelId, 'replace');
        this.startTarget(next);
      }
    }
    for (const target of targets) {
      if (!this.states.has(target.channelId)) this.startTarget(target);
    }
  }

  startTarget(target: RelayTarget): void {
    if (this.states.has(target.channelId)) return;
    const state: RelayProcessState = {
      target,
      child: null,
      attempts: 0,
      stopping: false,
      reconnectTimer: null,
      killTimer: null,
      degraded: false,
      lastProgressAt: this.now(),
      lastReportedStatus: null,
    };
    this.states.set(target.channelId, state);
    this.ensureWatchdog();
    this.spawnTarget(state);
  }

  private spawnTarget(state: RelayProcessState): void {
    state.attempts += 1;
    state.degraded = false;
    state.lastProgressAt = this.now();
    const args = buildFfmpegArgs(state.target, this.encodingProfile);
    const child = this.spawnProcess(this.ffmpegPath, args);
    state.child = child;
    this.reportStatus(state, 'live');

    child.stdout.on('data', () => {
      state.lastProgressAt = this.now();
      if (state.degraded) {
        state.degraded = false;
        this.reportStatus(state, 'live');
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      state.lastProgressAt = this.now();
      const line = scrubFfmpegStderr(chunk.toString('utf8')).trim();
      if (line) {
        this.logger.warn('ffmpeg diagnostic', { channelId: state.target.channelId, slug: state.target.slug, line });
      }
    });

    child.on('error', (error) => {
      state.degraded = true;
      this.reportStatus(state, 'degraded');
      this.logger.error('ffmpeg spawn failure', {
        channelId: state.target.channelId,
        slug: state.target.slug,
        message: scrubRtmpSecrets(error.message),
      });
    });

    child.on('exit', (code, signal) => {
      if (state.killTimer) {
        clearTimeout(state.killTimer);
        state.killTimer = null;
      }
      if (state.child === child) state.child = null;
      if (state.stopping) return;
      state.degraded = true;
      this.reportStatus(state, 'degraded');
      const delay = this.backoffDelay(state.attempts);
      this.logger.warn('ffmpeg exited; scheduling reconnect', {
        channelId: state.target.channelId,
        slug: state.target.slug,
        exitCode: code,
        signal,
        attempts: state.attempts,
        reconnectMs: delay,
      });
      state.reconnectTimer = setTimeout(() => {
        state.reconnectTimer = null;
        if (!state.stopping) this.spawnTarget(state);
      }, delay);
      state.reconnectTimer.unref?.();
    });
  }

  backoffDelay(attempt: number): number {
    return Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** Math.max(0, attempt - 1));
  }

  stopTarget(channelId: string, reason: RelayStopReason = 'manual'): void {
    const state = this.states.get(channelId);
    if (!state) return;
    state.stopping = true;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    if (state.child) {
      this.terminateChild(state, state.child);
    } else if (state.killTimer) {
      clearTimeout(state.killTimer);
      state.killTimer = null;
    }
    // Only explicit manual stops transition the channel to `offline`; archive/replace/shutdown
    // leave the desired DB status intact so restarts and archives behave cleanly.
    if (reason === 'manual') {
      this.reportStatus(state, 'offline');
    }
    this.states.delete(channelId);
    this.clearWatchdogIfIdle();
  }

  stopAll(reason: RelayStopReason = 'shutdown'): void {
    for (const channelId of [...this.states.keys()]) this.stopTarget(channelId, reason);
    this.clearWatchdogIfIdle();
  }

  getTelemetry(): RelayTelemetry {
    const states = [...this.states.values()];
    return {
      activeStreams: states.filter((state) => state.child !== null && !state.degraded).length,
      relayUptimeSec: Math.max(0, Math.floor((this.now() - this.startedAt) / 1000)),
      degradedChannels: states.filter((state) => state.degraded).map((state) => state.target.slug),
    };
  }
}
