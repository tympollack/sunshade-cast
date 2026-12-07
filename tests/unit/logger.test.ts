import { describe, expect, it } from 'vitest';
import { createLogger, redactSensitiveMetadata, type LogLevel } from '@digitalcanopy/cast-core';

describe('structured NDJSON logger', () => {
  it('emits single-line NDJSON with timestamp level service requestId message and meta', () => {
    const lines: string[] = [];
    const logger = createLogger({
      service: 'sunshade-cast-test',
      requestId: 'req-1',
      now: () => new Date('2026-12-07T20:30:00.000Z'),
      writer: (line: string, _level: LogLevel) => lines.push(line),
    });

    logger.info('relay started', { channelCount: 2 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
    const record = JSON.parse(lines[0] ?? '{}');
    expect(record).toMatchObject({
      timestamp: '2026-12-07T20:30:00.000Z',
      level: 'info',
      service: 'sunshade-cast-test',
      requestId: 'req-1',
      message: 'relay started',
      meta: { channelCount: 2 },
    });
  });

  it('recursively redacts token secret password authorization signature key stream_key and rtmp fields', () => {
    const redacted = redactSensitiveMetadata({
      nested: {
        token: 'plain-token',
        clientSecret: 'plain-secret',
        password: 'plain-password',
        authorization: 'Bearer abc',
        signature: 'sig',
        apiKey: 'key',
        stream_key: 'stream',
        rtmpUrl: 'rtmp://live.twitch.tv/app/live_12345_secret',
      },
      safe: 'visible',
    }) as Record<string, any>;

    for (const value of Object.values(redacted.nested)) expect(value).toBe('[REDACTED]');
    expect(redacted.safe).toBe('visible');
  });

  it('scrubs RTMP secrets embedded in freeform strings and log messages', () => {
    const lines: string[] = [];
    const logger = createLogger({ service: 'sunshade-cast-test', writer: (line) => lines.push(line) });
    logger.error('failed to connect rtmp://live.twitch.tv/app/live_12345_secret', {
      stderr: 'Output to rtmp://live.twitch.tv/app/live_12345_secret failed',
    });
    expect(lines[0]).not.toContain('live_12345_secret');
    expect(lines[0]).toContain('rtmp://live.twitch.tv/app/[REDACTED]');
  });

  it('serializes circular metadata without throwing', () => {
    const lines: string[] = [];
    const logger = createLogger({ service: 'sunshade-cast-test', writer: (line) => lines.push(line) });
    const meta: Record<string, unknown> = {};
    meta.self = meta;
    expect(() => logger.info('circular test', meta)).not.toThrow();
    expect(JSON.parse(lines[0] ?? '{}').meta.self).toBe('[CIRCULAR]');
  });
});
