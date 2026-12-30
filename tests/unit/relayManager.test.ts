import { afterEach, describe, expect, it, vi } from 'vitest';
import { containsRtmpSecret, createLogger } from '@digitalcanopy/cast-core';
import {
  DEFAULT_ENCODING_PROFILE,
  RelayManager,
  buildFfmpegArgs,
  type RelayChannelStatus,
  type SpawnedRelayProcess,
} from '../../apps/rtmp-relay/src/relayManager';
import { MockFFmpegProcess } from '../fixtures/mock-ffmpeg';

const SECRET_KEY = 'live_999888777_SUPERSECRETKEY';
const OUTPUT_URL = `rtmp://live.twitch.tv/app/${SECRET_KEY}`;

describe('RelayManager FFmpeg supervisor', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds Twitch CBR 2s-keyframe AAC args for live input and fallback slate modes', () => {
    const liveArgs = buildFfmpegArgs(
      { channelId: 'ch-1', slug: 'arena', inputUrl: 'rtmp://origin.internal/live/arena', outputUrl: OUTPUT_URL, mode: 'live' },
      DEFAULT_ENCODING_PROFILE,
    );
    expect(liveArgs).toContain('-b:v');
    expect(liveArgs).toContain('4500k');
    expect(liveArgs).toContain('-minrate');
    expect(liveArgs).toContain('-maxrate');
    expect(liveArgs).toContain('-g');
    expect(liveArgs).toContain('60');
    expect(liveArgs).toContain('-c:a');
    expect(liveArgs).toContain('aac');
    expect(liveArgs).toContain('-i');
    expect(liveArgs).toContain('rtmp://origin.internal/live/arena');

    const slateArgs = buildFfmpegArgs({ channelId: 'ch-1', slug: 'arena', outputUrl: OUTPUT_URL, mode: 'slate' });
    expect(slateArgs).toContain('lavfi');
    expect(slateArgs.some((arg) => arg.startsWith('color=c=#020617'))).toBe(true);
    expect(slateArgs.some((arg) => arg.startsWith('anullsrc='))).toBe(true);
  });

  it('reconnects with capped exponential backoff and never leaks stream keys into logs', async () => {
    vi.useFakeTimers();
    const logLines: string[] = [];
    const logger = createLogger({ service: 'relay-test', writer: (line) => logLines.push(line) });
    const spawned: MockFFmpegProcess[] = [];
    const statuses: RelayChannelStatus[] = [];

    const manager = new RelayManager({
      baseBackoffMs: 1_000,
      maxBackoffMs: 4_000,
      watchdogIntervalMs: 0,
      logger,
      spawnProcess: () => {
        const proc = new MockFFmpegProcess();
        spawned.push(proc);
        return proc as unknown as SpawnedRelayProcess;
      },
      onStatusChange: (_channelId, status) => {
        statuses.push(status);
      },
    });

    manager.startTarget({ channelId: 'ch-1', slug: 'arena', outputUrl: OUTPUT_URL, mode: 'slate' });
    expect(spawned).toHaveLength(1);
    expect(statuses).toEqual(['live']);

    spawned[0]!.emitStderr(`Output #0, flv, to ${OUTPUT_URL}: connection reset`);
    spawned[0]!.exit(1, null);
    await Promise.resolve();

    expect(statuses).toEqual(['live', 'degraded']);
    await vi.advanceTimersByTimeAsync(999);
    expect(spawned).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(spawned).toHaveLength(2);
    expect(statuses).toEqual(['live', 'degraded', 'live']);

    expect(manager.backoffDelay(1)).toBe(1_000);
    expect(manager.backoffDelay(2)).toBe(2_000);
    expect(manager.backoffDelay(3)).toBe(4_000);
    expect(manager.backoffDelay(4)).toBe(4_000);

    manager.stopAll();
    expect(statuses[statuses.length - 1]).toBe('offline');

    const joinedLogs = logLines.join('\n');
    expect(joinedLogs).not.toContain(SECRET_KEY);
    expect(joinedLogs).not.toContain(OUTPUT_URL);
    expect(containsRtmpSecret(joinedLogs)).toBe(false);
  });

  it('detects stalled pipelines, escalates SIGTERM to SIGKILL, and cleans up all processes on stopAll', async () => {
    vi.useFakeTimers();
    let currentTime = 10_000;
    const signals: Array<NodeJS.Signals | undefined> = [];
    let proc: MockFFmpegProcess | null = null;

    const manager = new RelayManager({
      now: () => currentTime,
      stallTimeoutMs: 5_000,
      watchdogIntervalMs: 0,
      killGraceMs: 2_000,
      spawnProcess: () => {
        proc = new MockFFmpegProcess();
        // Override kill so the process simulates a hung FFmpeg that ignores SIGTERM.
        Object.defineProperty(proc, 'kill', {
          value: (sig?: NodeJS.Signals) => {
            signals.push(sig);
            return true;
          },
        });
        return proc as unknown as SpawnedRelayProcess;
      },
    });

    manager.startTarget({ channelId: 'ch-stall', slug: 'stall-room', outputUrl: OUTPUT_URL });
    currentTime += 6_000;
    manager.checkStalledPipelines();

    expect(signals).toEqual(['SIGTERM']);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(signals).toEqual(['SIGTERM', 'SIGKILL']);

    manager.stopAll();
    expect(manager.getTelemetry().activeStreams).toBe(0);
    expect(manager.getTelemetry().degradedChannels).toEqual([]);
  });
});
