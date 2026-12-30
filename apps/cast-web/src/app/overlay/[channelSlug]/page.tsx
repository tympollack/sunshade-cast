import { ObsOverlayClient } from './ObsOverlayClient';

interface OverlayPageProps {
  params: Promise<{ channelSlug: string }>;
}

export const dynamic = 'force-dynamic';

export default async function ObsOverlayPage({ params }: OverlayPageProps) {
  const { channelSlug } = await params;
  return <ObsOverlayClient channelSlug={channelSlug} />;
}
