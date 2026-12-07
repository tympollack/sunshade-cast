interface OverlayPageProps {
  params: Promise<{ channelSlug: string }>;
}

export const dynamic = 'force-dynamic';

export default async function ObsOverlayPage({ params }: OverlayPageProps) {
  const { channelSlug } = await params;
  return (
    <main
      data-channel-slug={channelSlug}
      style={{
        width: 1920,
        height: 1080,
        overflow: 'hidden',
        background: 'transparent',
        position: 'relative',
      }}
    >
      <div style={{ position: 'absolute', right: 48, bottom: 48, width: 420, height: 236, border: '2px solid rgba(56,189,248,.7)', borderRadius: 16 }} />
      <div data-overlay-app="waiting" style={{ position: 'absolute', left: 48, top: 48, color: 'rgba(226,232,240,.85)' }}>
        {channelSlug}
      </div>
    </main>
  );
}
