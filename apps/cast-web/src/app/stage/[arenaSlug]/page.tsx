"use client";

import { use, useEffect, useState } from 'react';
import type { OpenCastFrame } from '@digitalcanopy/cast-core';
import { OPEN_CAST_BROADCAST_CHANNEL, type OpenCastBroadcastEnvelope } from '../../../lib/phoneSensorBridge';
import { castTokens } from '../../../lib/tokens';

export default function StageArenaPage({ params }: { params: Promise<{ arenaSlug: string }> }) {
  const { arenaSlug } = use(params);
  const [latest, setLatest] = useState<OpenCastFrame | null>(null);
  const [packetCount, setPacketCount] = useState(0);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(OPEN_CAST_BROADCAST_CHANNEL);
    channel.onmessage = (event: MessageEvent<OpenCastBroadcastEnvelope>) => {
      if (event.data?.arenaSlug !== arenaSlug || !event.data.frame) return;
      setLatest(event.data.frame);
      setPacketCount((count) => count + 1);
    };
    return () => {
      channel.close();
    };
  }, [arenaSlug]);

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '32px 24px', color: castTokens.color.textPrimary }}>
      <p style={{ color: castTokens.color.accent, textTransform: 'uppercase', letterSpacing: 2, fontSize: 12 }}>
        Live Arena Stage
      </p>
      <h1 style={{ marginTop: 4 }}>{arenaSlug}</h1>
      <p style={{ color: castTokens.color.textMuted }}>
        Packets received: <strong style={{ color: castTokens.color.textPrimary }}>{packetCount}</strong>
      </p>
      <section
        style={{
          padding: 16,
          background: castTokens.color.surface,
          border: `1px solid ${castTokens.color.border}`,
          borderRadius: castTokens.radius.lg,
        }}
      >
        <pre style={{ margin: 0, overflowX: 'auto', fontSize: 13 }}>
          {latest ? JSON.stringify(latest, null, 2) : 'Waiting for OpenCastFrame v1 packets for this arena.'}
        </pre>
      </section>
    </main>
  );
}
