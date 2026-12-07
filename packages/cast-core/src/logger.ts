import { scrubRtmpSecrets } from './security/rtmpScrubber.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogWriter = (line: string, level: LogLevel) => void;

export interface LoggerOptions {
  service: string;
  requestId?: string;
  writer?: LogWriter;
  now?: () => Date;
}

const SENSITIVE_KEY = /token|secret|password|authorization|signature|key|stream_key|rtmp/i;
const REDACTED = '[REDACTED]';

function redactUnknown(value: unknown, key = '', seen = new WeakSet<object>()): unknown {
  if (SENSITIVE_KEY.test(key)) return REDACTED;
  if (value instanceof Error) return { name: value.name, message: scrubRtmpSecrets(value.message) };
  if (Array.isArray(value)) return value.map((item) => redactUnknown(item, '', seen));
  if (value !== null && typeof value === 'object') {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    const output: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value)) output[childKey] = redactUnknown(childValue, childKey, seen);
    seen.delete(value);
    return output;
  }
  if (typeof value === 'string') return scrubRtmpSecrets(value);
  return value;
}

export function redactSensitiveMetadata<T>(value: T): T {
  return redactUnknown(value) as T;
}

function defaultWriter(line: string, level: LogLevel): void {
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export interface NdjsonLogRecord {
  timestamp: string;
  level: LogLevel;
  service: string;
  requestId?: string;
  message: string;
  meta?: unknown;
}

export function createLogger(options: LoggerOptions) {
  const writer = options.writer ?? defaultWriter;
  const now = options.now ?? (() => new Date());

  function write(level: LogLevel, message: string, meta?: unknown, requestId?: string): NdjsonLogRecord {
    const record: NdjsonLogRecord = {
      timestamp: now().toISOString(),
      level,
      service: options.service,
      message: scrubRtmpSecrets(message),
    };
    const effectiveRequestId = requestId ?? options.requestId;
    if (effectiveRequestId) record.requestId = effectiveRequestId;
    if (meta !== undefined) record.meta = redactSensitiveMetadata(meta);
    writer(JSON.stringify(record), level);
    return record;
  }

  return {
    debug: (message: string, meta?: unknown, requestId?: string) => write('debug', message, meta, requestId),
    info: (message: string, meta?: unknown, requestId?: string) => write('info', message, meta, requestId),
    warn: (message: string, meta?: unknown, requestId?: string) => write('warn', message, meta, requestId),
    error: (message: string, meta?: unknown, requestId?: string) => write('error', message, meta, requestId),
  };
}

export type CastLogger = ReturnType<typeof createLogger>;
