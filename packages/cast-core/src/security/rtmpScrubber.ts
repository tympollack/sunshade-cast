const REDACTED = '[REDACTED]';
const RTMP_URL_WITH_KEY = /\brtmps?:\/\/[^\s"'`<>]+\/[^\s"'`<>?]+/gi;
const TWITCH_STREAM_KEY = /\blive_[A-Za-z0-9_-]{8,}\b/g;
const YOUTUBE_STREAM_KEY = /\b[A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){2,3}\b/g;

function scrubUrlCandidate(candidate: string): string {
  const queryIndex = candidate.search(/[?#]/);
  let pathPart = queryIndex === -1 ? candidate : candidate.slice(0, queryIndex);
  const suffix = queryIndex === -1 ? '' : candidate.slice(queryIndex);
  const trailingMatch = /([:;,.!?]+)$/.exec(pathPart);
  const trailing = trailingMatch?.[0] ?? '';
  if (trailing) pathPart = pathPart.slice(0, -trailing.length);
  const match = /^(rtmps?:\/\/[^/]+)(\/[^/]+)\/([^/]+)$/i.exec(pathPart);
  if (!match) return candidate;
  return `${match[1]}${match[2]}/${REDACTED}${trailing}${suffix}`;
}

/** Removes stream keys from RTMP/RTMPS URLs and common bare Twitch or YouTube key formats. */
export function scrubRtmpSecrets(input: string): string {
  return input
    .replace(RTMP_URL_WITH_KEY, (candidate) => scrubUrlCandidate(candidate))
    .replace(TWITCH_STREAM_KEY, REDACTED)
    .replace(YOUTUBE_STREAM_KEY, REDACTED);
}

export function scrubFfmpegStderr(stderr: string): string {
  return stderr.split(/\r?\n/).map((line) => scrubRtmpSecrets(line)).join('\n');
}

export function containsRtmpSecret(input: string): boolean {
  RTMP_URL_WITH_KEY.lastIndex = 0;
  TWITCH_STREAM_KEY.lastIndex = 0;
  YOUTUBE_STREAM_KEY.lastIndex = 0;
  return RTMP_URL_WITH_KEY.test(input) || TWITCH_STREAM_KEY.test(input) || YOUTUBE_STREAM_KEY.test(input);
}

export const RTMP_REDACTED = REDACTED;
