"use client";

import { useEffect, useState } from 'react';
import {
  overlayStateSchema,
  routeOverlayStateByAppId,
  type NormalizedOverlayView,
} from '@digitalcanopy/cast-core';
import { createSupabaseBrowserClient } from '../../../lib/supabaseBrowser';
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
    let active = true;
    let cleanup: (() => void) | null = null;

    function applyState(raw: unknown) {
      const parsed = overlayStateSchema.safeParse(raw);
      if (!parsed.success) return;
      setView(routeOverlayStateByAppId(parsed.data));
    }

    async function subscribe() {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data: channel, error } = await supabase
          .schema('broadcast')
          .from('channels')
          .select('id,overlay_state')
          .eq('slug', channelSlug)
          .maybeSingle();

        if (!active || error || !channel) return;
        const channelId = String(channel.id);
        if (channel.overlay_state) applyState(channel.overlay_state);

        const rt = supabase
          .channel(`overlay:${channelId}`)
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'broadcast', table: 'channels', filter: `id=eq.${channelId}` },
            (payload) => {
              const next = (payload.new as { overlay_state?: unknown } | undefined)?.overlay_state;
              if (next) applyState(next);
            },
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'broadcast', table: 'sessions', filter: `channel_id=eq.${channelId}` },
            (payload) => {
              const telemetry = (payload.new as { telemetry?: { overlay_state?: unknown } } | undefined)?.telemetry;
              if (telemetry?.overlay_state) applyState(telemetry.overlay_state);
            },
          )
          .subscribe();

        cleanup = () => {
          void supabase.removeChannel(rt);
        };
      } catch {
        // Stay transparent when Supabase env is unavailable in OBS preview.
      }
    }

    void subscribe();
    return () => {
      active = false;
      cleanup?.();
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
