export interface ScrpInputFrame {
  timestampMs: number;
  width: number;
  height: number;
  rgba: Uint8Array;
}

export interface R2UploadConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  publicBaseUrl?: string;
}

/**
 * Encodes timestamped RGBA frames into the compact SunShade `SCRP` v1 binary format
 * consumed by `@digitalcanopy/replay-viewer`.
 */
export function encodeScrpReplayBinary(frames: ScrpInputFrame[]): Uint8Array {
  if (frames.length === 0) {
    throw new Error('At least one frame is required to encode a SCRP replay.');
  }
  const first = frames[0]!;
  const frameBytes = first.width * first.height * 4;
  const totalBytes = 20 + frames.length * (4 + frameBytes);
  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const lastTimestamp = frames[frames.length - 1]?.timestampMs ?? 0;
  bytes.set([0x53, 0x43, 0x52, 0x50], 0); // "SCRP"
  view.setUint32(4, 1, true);
  view.setUint32(8, frames.length, true);
  view.setUint32(12, Math.max(0, Math.round(lastTimestamp)) >>> 0, true);
  view.setUint16(16, first.width, true);
  view.setUint16(18, first.height, true);

  let offset = 20;
  for (const frame of frames) {
    if (frame.width !== first.width || frame.height !== first.height || frame.rgba.byteLength !== frameBytes) {
      throw new Error('All frames in a SCRP replay must share identical dimensions and RGBA byte length.');
    }
    view.setUint32(offset, Math.max(0, Math.round(frame.timestampMs)) >>> 0, true);
    offset += 4;
    bytes.set(frame.rgba, offset);
    offset += frameBytes;
  }

  return bytes;
}

export function isValidScrpBuffer(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 20) return false;
  return bytes[0] === 0x53 && bytes[1] === 0x43 && bytes[2] === 0x52 && bytes[3] === 0x50;
}

export function getR2UploadConfig(): R2UploadConfig | null {
  const endpoint = process.env.R2_UPLOAD_ENDPOINT?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  const publicBaseUrl = process.env.R2_PUBLIC_REPLAY_BASE_URL?.trim();
  return {
    endpoint: endpoint.replace(/\/$/, ''),
    bucket,
    accessKeyId,
    secretAccessKey,
    region: process.env.R2_REGION?.trim() || 'auto',
    ...(publicBaseUrl ? { publicBaseUrl: publicBaseUrl.replace(/\/$/, '') } : {}),
  };
}

export function isR2UploadConfigured(): boolean {
  return getR2UploadConfig() !== null;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return toHex(await crypto.subtle.digest('SHA-256', copy));
}

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(keyBytes.byteLength);
  keyCopy.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export interface UploadReplayOptions {
  config?: R2UploadConfig;
  fetcher?: typeof fetch;
  now?: Date;
}

/**
 * Signs and uploads an immutable `SCRP` replay binary to Cloudflare R2 using
 * AWS Signature Version 4 (Web Crypto HMAC-SHA256).
 */
export async function uploadReplayToR2(
  replayKey: string,
  bytes: Uint8Array,
  options: UploadReplayOptions = {},
): Promise<{ replayUrl: string | null }> {
  const config = options.config ?? getR2UploadConfig();
  if (!config) {
    throw new Error('R2 upload credentials are not configured.');
  }

  const normalizedKey = replayKey.replace(/^\/+/, '');
  const region = config.region ?? 'auto';
  const service = 's3';
  const { amzDate, dateStamp } = formatAmzDate(options.now ?? new Date());
  const endpointUrl = new URL(`${config.endpoint}/${config.bucket}/${normalizedKey}`);
  const host = endpointUrl.host;
  const canonicalUri = endpointUrl.pathname;
  const payloadHash = await sha256Hex(bytes);
  const cacheControl = 'public, max-age=31536000, immutable';
  const contentType = 'application/octet-stream';

  const canonicalHeaders =
    `cache-control:${cacheControl}\n` +
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'cache-control;content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = ['PUT', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(new TextEncoder().encode(canonicalRequest)),
  ].join('\n');

  const kDate = await hmacSha256(new TextEncoder().encode(`AWS4${config.secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex((await hmacSha256(kSigning, stringToSign)).buffer as ArrayBuffer);

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const bodyCopy = new Uint8Array(bytes.byteLength);
  bodyCopy.set(bytes);

  const fetcher = options.fetcher ?? fetch;
  const response = await fetcher(endpointUrl.toString(), {
    method: 'PUT',
    headers: {
      'Cache-Control': cacheControl,
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: bodyCopy,
  });

  if (!response.ok) {
    throw new Error(`R2 replay upload failed with HTTP ${response.status}.`);
  }

  return {
    replayUrl: config.publicBaseUrl ? `${config.publicBaseUrl}/${normalizedKey}` : null,
  };
}
