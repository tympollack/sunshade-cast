import type { Metadata } from 'next';
import { ReplayMount } from './ReplayMount';

interface ReplayPageProps {
  params: Promise<{ clipId: string }>;
}

export async function generateMetadata({ params }: ReplayPageProps): Promise<Metadata> {
  const { clipId } = await params;
  return {
    title: `SunShade Cast Replay ${clipId}`,
    openGraph: {
      title: 'SunShade Cast Replay',
      description: 'Watch this zero-egress SunShade broadcast replay.',
      type: 'video.other',
    },
  };
}

export default async function ReplayPage({ params }: ReplayPageProps) {
  const { clipId } = await params;
  return (
    <main style={{ maxWidth: 920, margin: '0 auto', padding: '32px 24px' }}>
      <p style={{ color: '#38bdf8', textTransform: 'uppercase', letterSpacing: 2 }}>SunShade Replay</p>
      <h1>Clip replay</h1>
      <ReplayMount clipId={clipId} baseUrl={process.env.R2_PUBLIC_REPLAY_BASE_URL ?? ''} />
    </main>
  );
}
