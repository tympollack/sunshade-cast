"use client";

import { useEffect, useState } from 'react';
import {
  overlayStateSchema,
  routeOverlayStateByAppId,
  type NormalizedOverlayView,
} from '@digitalcanopy/cast-core';
import { castTokens } from '../../../lib/tokens';

interface ObsOverlayClientProps {
  channelSlug: string;
}

export function ObsOverlayClient({ channelSlug }: ObsOverlayClientProps) {
  const [view, setView] = useState<NormalizedOverlayView | null>(null);

  useEffect(() => {
    const previousBg = document.body.style.background;
    const previousOverflow = document.body.style.overflow;
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.background = previousBg;
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    function applyState(raw: unknown) {
      const parsed = overlayStateSchema.safeParse(raw);
      if (!parsed.success) return;
      setView(routeOverlayStateByAppId(parsed.data));
    }

    const params = new URLSearchParams(window.location.search);
    params.set('mode', 'overlay');
    const streamUrl = `/api/channels/${encodeURIComponent(channelSlug)}/overlay/stream?${params.toString()}`;
    const source = new EventSource(streamUrl);

    const handlePayload = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as { overlayState?: unknown };
        if (parsed.overlayState) applyState(parsed.overlayState);
      } catch {
        // Ignore malformed SSE message frames.
      }
    };

    source.addEventListener('snapshot', handlePayload as EventListener);
    source.addEventListener('overlay', handlePayload as EventListener);

    return () => {
      source.removeEventListener('snapshot', handlePayload as EventListener);
      source.removeEventListener('overlay', handlePayload as EventListener);
      source.close();
    };
  }, [channelSlug]);

  const lowerThird = view?.lowerThird;
  const scoreboard = view?.scoreboard;
  const drama = view?.drama;
  const ticker = view?.ticker ?? [];

  return (
    <main
      data-channel-slug={channelSlug}
      data-overlay-app={view?.appId ?? 'waiting'}
      style={{
        width: castTokens.obs.width,
        height: castTokens.obs.height,
        overflow: 'hidden',
        background: 'transparent',
        position: 'relative',
        fontFamily: 'system-ui, sans-serif',
      }}
    >
      {/* Safe-area scoreboard */}
      <section
        style={{
          position: 'absolute',
          left: castTokens.obs.safeMarginX,
          top: castTokens.obs.safeMarginY,
          transition: `opacity ${castTokens.transition.fast}, transform ${castTokens.transition.fast}`,
          opacity: scoreboard ? 1 : 0,
          transform: scoreboard ? 'translateY(0)' : 'translateY(-16px)',
          background: 'rgba(2, 6, 23, 0.86)',
          border: `1px solid ${castTokens.color.borderAccent}`,
          borderRadius: castTokens.radius.md,
          padding: '12px 20px',
          color: castTokens.color.textPrimary,
          display: 'flex',
          gap: 20,
          alignItems: 'center',
        }}
      >
        <span style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 2, color: castTokens.color.accent }}>
          {view?.appId ?? ''}
        </span>
        {scoreboard ? (
          <>
            <span>
              {scoreboard.homeLabel}: <strong>{scoreboard.homeScore}</strong>
            </span>
            <span>
              {scoreboard.awayLabel}: <strong>{scoreboard.awayScore}</strong>
            </span>
            {scoreboard.hint ? <span style={{ color: castTokens.color.warning }}>{scoreboard.hint}</span> : null}
          </>
        ) : null}
      </section>

      {/* Drama Evaluator stinger badge */}
      <aside
        style={{
          position: 'absolute',
          right: castTokens.obs.safeMarginX,
          top: castTokens.obs.safeMarginY,
          maxWidth: 460,
          transition: `opacity ${castTokens.transition.fast}, transform ${castTokens.transition.fast}`,
          opacity: drama ? 1 : 0,
          transform: drama ? 'translateX(0)' : 'translateX(24px)',
          background: 'rgba(2, 6, 23, 0.88)',
          border: `2px solid ${castTokens.color.warning}`,
          borderRadius: castTokens.radius.md,
          padding: '10px 16px',
          color: castTokens.color.textPrimary,
        }}
      >
        {drama ? (
          <>
            <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 2, color: castTokens.color.warning }}>
              {drama.rating} drama · impulse {drama.crowdImpulse}
            </div>
            <div style={{ fontSize: 15, marginTop: 4 }}>{drama.reason}</div>
          </>
        ) : null}
      </aside>

      {/* Creator Presence Slot (V1 WebRTC PiP / V2 Avatar Rig seam) */}
      <div
        data-presence-slot="bottom-right"
        style={{
          position: 'absolute',
          right: castTokens.obs.safeMarginX,
          bottom: castTokens.obs.safeMarginY + 56,
          width: 420,
          height: 236,
          border: `2px solid ${castTokens.color.borderAccent}`,
          borderRadius: castTokens.radius.lg,
          background: 'transparent',
        }}
      />

      {/* Animated Lower-Third */}
      <section
        style={{
          position: 'absolute',
          left: castTokens.obs.safeMarginX,
          bottom: castTokens.obs.safeMarginY + 64,
          maxWidth: 780,
          transition: `opacity ${castTokens.transition.normal}, transform ${castTokens.transition.normal}`,
          opacity: lowerThird?.visible ? 1 : 0,
          transform: lowerThird?.visible ? 'translateX(0)' : 'translateX(-32px)',
          background: 'rgba(2, 6, 23, 0.9)',
          borderLeft: `6px solid ${lowerThird?.accent ?? castTokens.color.accent}`,
          borderRadius: castTokens.radius.sm,
          padding: '14px 22px',
          color: castTokens.color.textPrimary,
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.15 }}>{lowerThird?.headline ?? ''}</div>
        {lowerThird?.subline ? (
          <div style={{ fontSize: 16, color: castTokens.color.textSecondary, marginTop: 4 }}>{lowerThird.subline}</div>
        ) : null}
      </section>

      {/* Bottom Ticker */}
      <footer
        style={{
          position: 'absolute',
          left: castTokens.obs.safeMarginX,
          right: castTokens.obs.safeMarginX,
          bottom: castTokens.obs.safeMarginY,
          height: 40,
          display: 'flex',
          alignItems: 'center',
          gap: 28,
          padding: '0 20px',
          borderRadius: castTokens.radius.sm,
          background: 'rgba(2, 6, 23, 0.86)',
          color: castTokens.color.textSecondary,
          fontSize: 15,
          transition: `opacity ${castTokens.transition.fast}`,
          opacity: ticker.length > 0 ? 1 : 0,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
        }}
      >
        {ticker.map((item) => (
          <span key={item.id}>
            {item.tag ? <strong style={{ color: castTokens.color.accent, marginRight: 6 }}>{item.tag}</strong> : null}
            {item.label}
          </span>
        ))}
      </footer>
    </main>
  );
}
