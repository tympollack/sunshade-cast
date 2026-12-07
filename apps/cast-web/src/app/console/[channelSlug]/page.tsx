interface ConsolePageProps {
  params: Promise<{ channelSlug: string }>;
}

export default async function GuestCasterConsolePage({ params }: ConsolePageProps) {
  const { channelSlug } = await params;
  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '32px 24px' }}>
      <p style={{ color: '#38bdf8', textTransform: 'uppercase', letterSpacing: 2 }}>Guest Caster Console</p>
      <h1>{channelSlug}</h1>
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 16 }}>
        <article style={{ border: '1px solid #334155', borderRadius: 12, padding: 16 }}>
          <h2>Overlay state</h2>
          <p>Connects to broadcast overlay_state telemetry through the game-agnostic app_id contract.</p>
        </article>
        <article style={{ border: '1px solid #334155', borderRadius: 12, padding: 16 }}>
          <h2>Presence</h2>
          <p>Uses the V1 WebRTC picture-in-picture creator track while preserving the V2 avatar rig seam.</p>
        </article>
        <article style={{ border: '1px solid #334155', borderRadius: 12, padding: 16 }}>
          <h2>Clip markers</h2>
          <p>Registers clip payloads in broadcast.clips and mints cast_clip shortlinks through SunShade Links.</p>
        </article>
      </section>
    </main>
  );
}
