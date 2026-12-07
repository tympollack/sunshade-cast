import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { createLogger, scrubFfmpegStderr, type CastLogger } from '@digitalcanopy/cast-core';

export interface RelayTarget {
  channelId: string;
  slug: string;
  inputUrl: string;
  outputUrl: string;
}

export interface RelayTelemetry {
  activeStreams: number;
  relayUptimeSec: number;
  degradedChannels: string[];
}

interface RelayProcessState {
  target: RelayTarget;
  child: ChildProcessByStdio<null, Readable, Readable> | null;
  attempts: number;
  stopping: boolean;
  reconnectTimer: NodeJS.Timeout | null;
  degraded: boolean;
}

export interface RelayManagerOptions {
  ffmpegPath?: string;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  logger?: CastLogger;
  now?: () => number;
}

export class RelayManager {
  private readonly states = new Map<string, RelayProcessState>();
  private readonly startedAt: number;
  private readonly ffmpegPath: string;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly logger: CastLogger;
  private readonly now: () => number;

  constructor(options: RelayManagerOptions = {}) {
    this.startedAt = (options.now ?? Date.now)();
    this.ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
    this.baseBackoffMs = options.baseBackoffMs ?? 1_000;
    this.maxBackoffMs = options.maxBackoffMs ?? 30_000;
    this.logger = options.logger ?? createLogger({ service: 'sunshade-cast-relay' });
    this.now = options.now ?? Date.now;
  }

  syncTargets(targets: RelayTarget[]): void {
    const wanted = new Map(targets.map((target) => [target.channelId, target]));
    for (const [channelId, state] of this.states) {
      const next = wanted.get(channelId);
      if (!next) this.stopTarget(channelId);
      else if (next.inputUrl !== state.target.inputUrl || next.outputUrl !== state.target.outputUrl) {
        this.stopTarget(channelId);
        this.startTarget(next);
      }
    }
    for (const target of targets) if (!this.states.has(target.channelId)) this.startTarget(target);
  }

  startTarget(target: RelayTarget): void {
    if (this.states.has(target.channelId)) return;
    const state: RelayProcessState = { target, child: null, attempts: 0, stopping: false, reconnectTimer: null, degraded: false };
    this.states.set(target.channelId, state);
    this.spawnTarget(state);
  }

  private spawnTarget(state: RelayProcessState): void {
    state.attempts += 1;
    state.degraded = false;
    const args = ['-hide_banner', '-loglevel', 'warning', '-re', '-i', state.target.inputUrl, '-c', 'copy', '-f', 'flv', state.target.outputUrl];
    const child = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    state.child = child;

    child.stderr.on('data', (chunk: Buffer) => {
      const line = scrubFfmpegStderr(chunk.toString('utf8')).trim();
      if (line) this.logger.warn('ffmpeg diagnostic', { channelId: state.target.channelId, slug: state.target.slug, line });
    });

    child.on('error', (error) => {
      state.degraded = true;
      this.logger.error('ffmpeg spawn failure', { channelId: state.target.channelId, slug: state.target.slug, error });
    });

    child.on('exit', (code, signal) => {
      state.child = null;
      if (state.stopping) return;
      state.degraded = true;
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
    });
  }

  backoffDelay(attempt: number): number {
    return Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** Math.max(0, attempt - 1));
  }

  stopTarget(channelId: string): void {
    const state = this.states.get(channelId);
    if (!state) return;
    state.stopping = true;
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
    state.child?.kill('SIGTERM');
    this.states.delete(channelId);
  }

  stopAll(): void {
    for (const channelId of [...this.states.keys()]) this.stopTarget(channelId);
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
