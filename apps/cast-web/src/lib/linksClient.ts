import { z } from 'zod';

const mintedLinkSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string(),
    slug: z.string(),
    destination_url: z.string().url(),
    channel_tag: z.string(),
  }).passthrough(),
});

export type MintedCastClipLink = z.infer<typeof mintedLinkSchema>['data'];

export async function mintCastClipShortlink(input: {
  clipId: string;
  destinationUrl: string;
  title: string;
}): Promise<MintedCastClipLink> {
  const baseUrl = process.env.LINKS_API_URL;
  const apiKey = process.env.SUNSHADE_MASTER_API_KEY;
  if (!baseUrl || !apiKey) throw new Error('LINKS_API_URL and SUNSHADE_MASTER_API_KEY are required.');

  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/api/v1/links`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      slug: `cast-${input.clipId.slice(0, 12)}`,
      destination_url: input.destinationUrl,
      title: input.title,
      description: 'SunShade Cast clip replay',
      channel_tag: 'cast_clip',
      is_active: true,
    }),
    cache: 'no-store',
  });

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof payload === 'object' && payload !== null && 'error' in payload ? String((payload as { error?: unknown }).error) : `HTTP ${response.status}`;
    throw new Error(`Unable to mint cast clip shortlink: ${message}`);
  }

  const parsed = mintedLinkSchema.safeParse(payload);
  if (!parsed.success) throw new Error('SunShade Links returned an unexpected minting response.');
  return parsed.data.data;
}
