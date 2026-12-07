export interface ReplayFrame {
  timestampMs: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
}

export interface ReplayPayload {
  frameCount: number;
  durationMs: number;
  frames: ReplayFrame[];
}

interface ReplayHeader {
  version: number;
  frameCount: number;
  durationMs: number;
  width: number;
  height: number;
}

function parseHeader(bytes: Uint8Array): ReplayHeader {
  if (bytes.byteLength < 20) throw new Error('Replay payload is too small to contain a header.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0);
  if (magic !== 'SCRP') throw new Error('Unsupported replay payload magic.');
  return {
    version: view.getUint32(4, true),
    frameCount: view.getUint32(8, true),
    durationMs: view.getUint32(12, true),
    width: view.getUint16(16, true),
    height: view.getUint16(18, true),
  };
}

/** Fetches and decodes the compact SunShade replay binary format. */
export function decodeReplayPayload(buffer: ArrayBuffer): ReplayPayload {
  const bytes = new Uint8Array(buffer);
  const header = parseHeader(bytes);
  if (header.version !== 1) throw new Error(`Unsupported replay payload version ${header.version}.`);
  const frameBytes = header.width * header.height * 4;
  const expectedBytes = 20 + header.frameCount * (4 + frameBytes);
  if (bytes.byteLength < expectedBytes) throw new Error('Replay payload is truncated.');

  const frames: ReplayFrame[] = [];
  let offset = 20;
  for (let index = 0; index < header.frameCount; index += 1) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
    const timestampMs = view.getUint32(0, true);
    offset += 4;
    frames.push({
      timestampMs,
      width: header.width,
      height: header.height,
      rgba: new Uint8ClampedArray(bytes.buffer.slice(offset, offset + frameBytes)),
    });
    offset += frameBytes;
  }
  return { frameCount: header.frameCount, durationMs: header.durationMs, frames };
}

export async function loadReplay(url: string, fetcher: typeof fetch = fetch): Promise<ReplayPayload> {
  const response = await fetcher(url, { credentials: 'omit', cache: 'force-cache' });
  if (!response.ok) throw new Error(`Replay fetch failed with HTTP ${response.status}.`);
  return decodeReplayPayload(await response.arrayBuffer());
}
