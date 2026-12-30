import type { Metadata } from 'next';
import { ReplayMount } from './ReplayMount';

interface ReplayPageProps {
  params: Promise<{ clipId: string }>;
}

interface PublicClipMetadata {
  id: string;
  title: string;
  duration_ms: number;
  replay_key: string;
  replay_url: string | null;
}

async function fetchPublicClip(clipId: string): Promise<PublicClipMetadata | null> {
  if (!((process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) && process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    return null;
  }
  try {
    const { createServiceRoleClient } = await import('../../../lib/supabase');
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .schema('broadcast')
      .from('clips')
      .select('id,title,duration_ms,replay_key,replay_url')
      .eq('id', clipId)
      .eq('is_public', true)
      .maybeSingle();

    if (error || !data) return null;
    return data as PublicClipMetadata;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: ReplayPageProps): Promise<Metadata> {
  const { clipId } = await params;
  const clip = await fetchPublicClip(clipId);
  const title = clip ? `${clip.title} — SunShade Cast Replay` : `SunShade Cast Replay ${clipId}`;
  const description = clip
    ? `Watch this ${Math.max(1, Math.round(clip.duration_ms / 1000))}s zero-egress SunShade broadcast replay.`
    : 'Watch this zero-egress SunShade broadcast replay.';
  const canonicalBase = (process.env.NEXT_PUBLIC_CAST_URL || 'https://cast-stag.sunshade.icu').replace(/\/$/, '');
  const pageUrl = `${canonicalBase}/replay/${encodeURIComponent(clipId)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'video.other',
      url: pageUrl,
      siteName: 'SunShade Cast',
    },
    twitter: {
      card: 'player',
      title,
      description,
      players: {
        playerUrl: pageUrl,
        streamUrl: clip?.replay_url ?? pageUrl,
        width: 1280,
        height: 720,
      },
    },
  };
}

export default async function ReplayPage({ params }: ReplayPageProps) {
  const { clipId } = await params;
  const clip = await fetchPublicClip(clipId);
  const r2BaseUrl = process.env.R2_PUBLIC_REPLAY_BASE_URL ?? '';

  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '32px 24px' }}>
      <p style={{ color: '#38bdf8', textTransform: 'uppercase', letterSpacing: 2 }}>SunShade Replay</p>
      <h1>{clip?.title ?? 'Clip replay'}</h1>
      <ReplayMount
        clipId={clipId}
        baseUrl={r2BaseUrl}
        {...(clip?.replay_key ? { replayKey: clip.replay_key } : {})}
        {...(clip?.replay_url ? { replayUrl: clip.replay_url } : {})}
      />
    </main>
  );
}
