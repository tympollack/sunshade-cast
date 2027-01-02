import { createLogger, type CastLogger } from '@digitalcanopy/cast-core';
import { z } from 'zod';

export const CAST_CLIP_CHANNEL_TAG = 'cast_clip' as const;
export const LINKS_PROD_API_URL = 'https://links.sunshade.icu';
export const LINKS_STAG_API_URL = 'https://links-stag.sunshade.icu';

const mintedLinkResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string().min(1),
    slug: z.string().min(1),
    destination_url: z.string().url(),
    channel_tag: z.literal(CAST_CLIP_CHANNEL_TAG),
    short_url: z.string().url().optional(),
  }).passthrough(),
});

export type MintedCastClipLink = z.infer<typeof mintedLinkResponseSchema>['data'] & {
  short_url: string;
};

export interface MintCastClipShortlinkInput {
  clipId: string;
  destinationUrl: string;
  title: string;
}

export interface MintCastClipShortlinkOptions {
  baseUrl?: string;
  apiKey?: string;
  fetcher?: typeof fetch;
  logger?: CastLogger;
  requestId?: string;
  timeoutMs?: number;
}

const defaultLogger = createLogger({ service: 'sunshade-cast-web' });

function isProductionRuntime(): boolean {
  if (process.env.SUNSHADE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
    return true;
  }
  const castUrl = process.env.NEXT_PUBLIC_CAST_URL?.trim();
  if (!castUrl) return false;
  try {
    return new URL(castUrl).hostname === 'cast.sunshade.icu';
  } catch {
    return false;
  }
}

/**
 * Resolves the SunShade Links API origin (`links.sunshade.icu` in production,
 * `links-stag.sunshade.icu` in staging/default), preferring explicit `LINKS_API_URL`.
 */
export function resolveLinksApiUrl(explicitBaseUrl?: string): string {
  const raw = (explicitBaseUrl ?? process.env.LINKS_API_URL ?? '').trim();
  if (!raw) {
    return isProductionRuntime() ? LINKS_PROD_API_URL : LINKS_STAG_API_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('LINKS_API_URL must be a valid http(s) URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('LINKS_API_URL must use http or https.');
  }
  return raw.replace(/\/+$/, '');
}

/**
 * Derives a deterministic, URL-safe shortlink slug for a broadcast clip.
 */
export function buildCastClipSlug(clipId: string): string {
  const normalized = clipId.replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 12);
  if (!normalized) {
    throw new Error('A valid clipId is required to build a cast clip shortlink slug.');
  }
  return `cast-${normalized}`;
}

function scrubSecretText(text: string, apiKey: string): string {
  const scrubbed = apiKey ? text.split(apiKey).join('[REDACTED]') : text;
  return scrubbed.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
}

/**
 * Mints a `cast_clip` shortlink via SunShade Links (`POST /api/v1/links`).
 * Emits structured NDJSON logs with all credential/authorization headers redacted.
 */
export async function mintCastClipShortlink(
  input: MintCastClipShortlinkInput,
  options: MintCastClipShortlinkOptions = {},
): Promise<MintedCastClipLink> {
  const logger = options.logger ?? defaultLogger;
  const baseUrl = resolveLinksApiUrl(options.baseUrl);
  const apiKey = (options.apiKey ?? process.env.SUNSHADE_MASTER_API_KEY ?? '').trim();
  if (!apiKey) {
    logger.warn('cast clip shortlink skipped: missing api key', {
      clipId: input.clipId,
      baseUrl,
      channel_tag: CAST_CLIP_CHANNEL_TAG,
    }, options.requestId);
    throw new Error('SUNSHADE_MASTER_API_KEY is required.');
  }

  const slug = buildCastClipSlug(input.clipId);
  const endpoint = `${baseUrl}/api/v1/links`;
  const headers: Record<string, string> = {
    authorization: `Bearer ${apiKey}`,
    'content-type': 'application/json',
  };

  logger.info('minting cast clip shortlink', {
    endpoint,
    slug,
    clipId: input.clipId,
    channel_tag: CAST_CLIP_CHANNEL_TAG,
    headers,
  }, options.requestId);

  const fetcher = options.fetcher ?? fetch;
  const response = await fetcher(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      slug,
      destination_url: input.destinationUrl,
      title: input.title,
      description: 'SunShade Cast clip replay',
      channel_tag: CAST_CLIP_CHANNEL_TAG,
      is_active: true,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
  });

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const rawMessage =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? String((payload as { error?: unknown }).error)
        : `HTTP ${response.status}`;
    const safeMessage = scrubSecretText(rawMessage, apiKey);
    logger.warn('cast clip shortlink minting failed', {
      endpoint,
      slug,
      clipId: input.clipId,
      status: response.status,
      error: safeMessage,
      headers,
    }, options.requestId);
    throw new Error(`Unable to mint cast clip shortlink: ${safeMessage}`);
  }

  const parsed = mintedLinkResponseSchema.safeParse(payload);
  if (!parsed.success) {
    logger.warn('cast clip shortlink returned unexpected payload', {
      endpoint,
      slug,
      clipId: input.clipId,
      channel_tag: CAST_CLIP_CHANNEL_TAG,
    }, options.requestId);
    throw new Error('SunShade Links returned an unexpected minting response.');
  }

  const minted: MintedCastClipLink = {
    ...parsed.data.data,
    short_url: parsed.data.data.short_url ?? `${baseUrl}/${parsed.data.data.slug}`,
  };

  logger.info('cast clip shortlink minted', {
    endpoint,
    clipId: input.clipId,
    linkId: minted.id,
    slug: minted.slug,
    channel_tag: minted.channel_tag,
  }, options.requestId);

  return minted;
}
