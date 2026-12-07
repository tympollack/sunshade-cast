import { describe, expect, it } from 'vitest';
import { containsRtmpSecret, scrubFfmpegStderr, scrubRtmpSecrets } from '@digitalcanopy/cast-core';

describe('RTMP stream-key scrubber', () => {
  it('redacts Twitch RTMP keys while preserving ingest host and app path', () => {
    const input = 'connecting to rtmp://live.twitch.tv/app/live_12345_secret now';
    expect(scrubRtmpSecrets(input)).toBe('connecting to rtmp://live.twitch.tv/app/[REDACTED] now');
    expect(scrubRtmpSecrets(input)).not.toContain('live_12345_secret');
  });

  it('redacts YouTube RTMP keys in FFmpeg stderr lines', () => {
    const stderr = [
      'Input #0, flv, from rtmp://a.rtmp.youtube.com/live2/abcd-1234-efgh-5678:',
      'Output #0, flv, to rtmp://live.twitch.tv/app/live_999999_secret:',
    ].join('\n');
    const scrubbed = scrubFfmpegStderr(stderr);
    expect(scrubbed).toContain('rtmp://a.rtmp.youtube.com/live2/[REDACTED]:');
    expect(scrubbed).toContain('rtmp://live.twitch.tv/app/[REDACTED]:');
    expect(scrubbed).not.toContain('abcd-1234-efgh-5678');
    expect(scrubbed).not.toContain('live_999999_secret');
  });

  it('preserves query strings after redaction', () => {
    const input = 'rtmp://ingest.example.test/live/live_abcdef123456?mux=1';
    expect(scrubRtmpSecrets(input)).toBe('rtmp://ingest.example.test/live/[REDACTED]?mux=1');
  });

  it('detects secrets and leaves non-secret diagnostic text unchanged', () => {
    expect(containsRtmpSecret('rtmp://live.twitch.tv/app/live_12345_secret')).toBe(true);
    expect(containsRtmpSecret('encoder bitrate changed to 6000 kbps')).toBe(false);
    expect(scrubRtmpSecrets('encoder bitrate changed to 6000 kbps')).toBe('encoder bitrate changed to 6000 kbps');
  });
});
