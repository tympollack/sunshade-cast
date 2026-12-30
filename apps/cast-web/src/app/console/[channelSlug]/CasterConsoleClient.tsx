"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  overlayStateSchema,
  routeOverlayStateByAppId,
  type NormalizedOverlayView,
  type OverlayState,
} from '@digitalcanopy/cast-core';
import { createSupabaseBrowserClient } from '../../../lib/supabaseBrowser';
import { castTokens } from '../../../lib/tokens';

interface InviteSummary {
  id: string;
  display_name: string;
  email: string | null;
  expires_at: string;
  revoked_at: string | null;
  permissions: string[];
  created_at: string;
}

interface TelemetryEventEntry {
  id: string;
  timestamp: string;
  appId: string;
  summary: string;
  rating?: string;
}

interface CasterConsoleClientProps {
  channelSlug: string;
}

export function CasterConsoleClient({ channelSlug }: CasterConsoleClientProps) {
  const [connectionState, setConnectionState] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const [channelId, setChannelId] = useState<string | null>(null);
  const [appId, setAppId] = useState('dart-up');
  const [revision, setRevision] = useState(0);
  const [focusMatchId, setFocusMatchId] = useState('');
  const [lowerThirdVisible, setLowerThirdVisible] = useState(false);
  const [lowerThirdHeadline, setLowerThirdHeadline] = useState('');
  const [lowerThirdSubline, setLowerThirdSubline] = useState('');
  const [tickerText, setTickerText] = useState('');
  const [currentView, setCurrentView] = useState<NormalizedOverlayView | null>(null);
  const [events, setEvents] = useState<TelemetryEventEntry[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [clipTitle, setClipTitle] = useState('');
  const [clipDurationSec, setClipDurationSec] = useState(15);
  const [invites, setInvites] = useState<InviteSummary[]>([]);
  const [inviteName, setInviteName] = useState('');
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);

  const applyOverlayPayload = useCallback((rawOverlay: unknown, sourceLabel: string) => {
    const parsed = overlayStateSchema.safeParse(rawOverlay);
    if (!parsed.success) return;
    const view = routeOverlayStateByAppId(parsed.data);
    setCurrentView(view);
    setAppId(view.appId);
    setRevision(view.revision);
    if (view.focusMatchId) setFocusMatchId(view.focusMatchId);
    if (view.lowerThird) {
      setLowerThirdVisible(view.lowerThird.visible);
      setLowerThirdHeadline(view.lowerThird.headline);
      setLowerThirdSubline(view.lowerThird.subline);
    }
    const summary = view.drama
      ? `[${view.drama.rating.toUpperCase()}] ${view.drama.reason}`
      : `${sourceLabel} rev ${view.revision}`;
    setEvents((prev) => [
      {
        id: `${view.appId}-${view.revision}-${Date.now()}`,
        timestamp: view.updatedAt,
        appId: view.appId,
        summary,
        ...(view.drama ? { rating: view.drama.rating } : {}),
      },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const loadInvites = useCallback(async () => {
    try {
      const response = await fetch(`/api/channels/${encodeURIComponent(channelSlug)}/invites`, { cache: 'no-store' });
      if (!response.ok) return;
      const body = (await response.json()) as { invites?: InviteSummary[] };
      setInvites(Array.isArray(body.invites) ? body.invites : []);
    } catch {
      setInvites([]);
    }
  }, [channelSlug]);

  useEffect(() => {
    let active = true;
    async function fetchInitialInvites() {
      try {
        const response = await fetch(`/api/channels/${encodeURIComponent(channelSlug)}/invites`, { cache: 'no-store' });
        if (!active || !response.ok) return;
        const body = (await response.json()) as { invites?: InviteSummary[] };
        if (active) setInvites(Array.isArray(body.invites) ? body.invites : []);
      } catch {
        if (active) setInvites([]);
      }
    }
    void fetchInitialInvites();
    return () => {
      active = false;
    };
  }, [channelSlug]);

  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | null = null;

    async function connect() {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data: channel, error: channelError } = await supabase
          .schema('broadcast')
          .from('channels')
          .select('id,overlay_state')
          .eq('slug', channelSlug)
          .maybeSingle();

        if (!active) return;
        if (channelError || !channel) {
          setConnectionState('offline');
          return;
        }

        const resolvedId = String(channel.id);
        setChannelId(resolvedId);
        if (channel.overlay_state) applyOverlayPayload(channel.overlay_state, 'initial');

        const realtimeChannel = supabase
          .channel(`console:${resolvedId}`)
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'broadcast', table: 'channels', filter: `id=eq.${resolvedId}` },
            (payload) => {
              const next = (payload.new as { overlay_state?: unknown } | undefined)?.overlay_state;
              if (next) applyOverlayPayload(next, 'channel');
            },
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'broadcast', table: 'sessions', filter: `channel_id=eq.${resolvedId}` },
            (payload) => {
              const telemetry = (payload.new as { telemetry?: { overlay_state?: unknown } } | undefined)?.telemetry;
              if (telemetry?.overlay_state) applyOverlayPayload(telemetry.overlay_state, 'session');
            },
          )
          .subscribe((status) => {
            if (!active) return;
            if (status === 'SUBSCRIBED') setConnectionState('live');
            else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              setConnectionState('offline');
            }
          });

        cleanup = () => {
          void supabase.removeChannel(realtimeChannel);
        };
      } catch {
        if (active) setConnectionState('offline');
      }
    }

    void connect();
    return () => {
      active = false;
      cleanup?.();
    };
  }, [applyOverlayPayload, channelSlug]);

  const cardStyle = useMemo(
    () => ({
      background: castTokens.color.surface,
      border: `1px solid ${castTokens.color.border}`,
      borderRadius: castTokens.radius.lg,
      padding: castTokens.space.md,
    }),
    [],
  );

  const inputStyle = useMemo(
    () => ({
      width: '100%',
      boxSizing: 'border-box' as const,
      padding: '8px 10px',
      borderRadius: castTokens.radius.sm,
      border: `1px solid ${castTokens.color.border}`,
      background: castTokens.color.canvas,
      color: castTokens.color.textPrimary,
      fontSize: 14,
    }),
    [],
  );

  const buttonStyle = useMemo(
    () => ({
      padding: '8px 14px',
      borderRadius: castTokens.radius.sm,
      border: `1px solid ${castTokens.color.borderAccent}`,
      background: castTokens.color.surfaceElevated,
      color: castTokens.color.textPrimary,
      cursor: 'pointer',
      fontSize: 13,
      fontWeight: 600,
    }),
    [],
  );

  async function publishOverlayState(overrides?: { lowerThirdVisible?: boolean }) {
    const nextVisible = overrides?.lowerThirdVisible ?? lowerThirdVisible;
    const nextOverlay: OverlayState = {
      app_id: appId.trim() || 'dart-up',
      revision: revision + 1,
      updated_at: new Date().toISOString(),
      payload: {
        ...(currentView?.rawPayload ?? {}),
        ...(focusMatchId.trim() ? { activeMatchId: focusMatchId.trim() } : {}),
        lowerThird: {
          visible: nextVisible,
          headline: lowerThirdHeadline.trim(),
          subline: lowerThirdSubline.trim(),
          accent: castTokens.color.accent,
        },
        ticker: tickerText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
          .map((label, idx) => ({ id: `ticker-${idx}`, label })),
      },
      presence: null,
    };

    try {
      const response = await fetch(`/api/channels/${encodeURIComponent(channelSlug)}/overlay`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(nextOverlay),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setStatusMessage(body.error ?? 'Failed to publish overlay state.');
        return;
      }
      setLowerThirdVisible(nextVisible);
      applyOverlayPayload(nextOverlay, 'console');
      setStatusMessage(`Overlay updated (rev ${nextOverlay.revision}).`);
    } catch {
      setStatusMessage('Network error while updating overlay.');
    }
  }

  async function snapReplayClip() {
    const title = clipTitle.trim() || `${channelSlug} highlight`;
    const durationMs = Math.max(1_000, Math.min(600_000, Math.round(clipDurationSec * 1_000)));
    const replayKey = `clips/${channelSlug}/${Date.now()}.scrp`;
    try {
      const response = await fetch('/api/clips', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          channelSlug,
          title,
          durationMs,
          replayKey,
          metadata: { app_id: appId, focusMatchId: focusMatchId || null },
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setStatusMessage(body.error ?? 'Failed to snap replay clip.');
        return;
      }
      setClipTitle('');
      setStatusMessage(`Replay clip queued (${replayKey}).`);
    } catch {
      setStatusMessage('Network error while creating replay clip.');
    }
  }

  async function createInvite() {
    if (!inviteName.trim()) {
      setStatusMessage('Enter a guest caster display name.');
      return;
    }
    try {
      const response = await fetch(`/api/channels/${encodeURIComponent(channelSlug)}/invites`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          displayName: inviteName.trim(),
          expiresInMinutes: 240,
          permissions: ['overlay_control', 'clip_create'],
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setStatusMessage(body.error ?? 'Failed to create guest invite.');
        return;
      }
      const body = (await response.json()) as { inviteUrl?: string };
      setLatestInviteUrl(body.inviteUrl ?? null);
      setInviteName('');
      await loadInvites();
      setStatusMessage('Guest caster invite created.');
    } catch {
      setStatusMessage('Network error while creating invite.');
    }
  }

  async function revokeInvite(inviteId: string) {
    try {
      const response = await fetch(`/api/channels/${encodeURIComponent(channelSlug)}/invites/${encodeURIComponent(inviteId)}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        setStatusMessage('Failed to revoke guest invite.');
        return;
      }
      await loadInvites();
      setStatusMessage('Guest caster invite revoked.');
    } catch {
      setStatusMessage('Network error while revoking invite.');
    }
  }

  const badgeColor =
    connectionState === 'live'
      ? castTokens.color.success
      : connectionState === 'connecting'
        ? castTokens.color.warning
        : castTokens.color.danger;

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: '32px 24px', color: castTokens.color.textPrimary }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <p style={{ margin: 0, color: castTokens.color.accent, textTransform: 'uppercase', letterSpacing: 2, fontSize: 12 }}>
            Guest Caster Console
          </p>
          <h1 style={{ margin: '4px 0 0' }}>{channelSlug}</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: badgeColor, display: 'inline-block' }} />
          <span>{connectionState === 'live' ? 'Realtime Connected' : connectionState === 'connecting' ? 'Connecting...' : 'Disconnected'}</span>
          {channelId ? <span style={{ color: castTokens.color.textMuted }}>rev {revision}</span> : null}
        </div>
      </header>

      {statusMessage ? (
        <div
          role="status"
          style={{
            marginBottom: 16,
            padding: '10px 14px',
            borderRadius: castTokens.radius.md,
            border: `1px solid ${castTokens.color.borderAccent}`,
            background: castTokens.color.surface,
            color: castTokens.color.textSecondary,
            fontSize: 13,
          }}
        >
          {statusMessage}
        </div>
      ) : null}

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <article style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Overlay Controls</h2>
          <label style={{ display: 'block', marginBottom: 10, fontSize: 12, color: castTokens.color.textMuted }}>
            Active App ID
            <select value={appId} onChange={(e) => setAppId(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
              <option value="dart-up">dart-up</option>
              <option value="puk-huk">puk-huk</option>
              <option value="wsw">wsw</option>
            </select>
          </label>
          <label style={{ display: 'block', marginBottom: 10, fontSize: 12, color: castTokens.color.textMuted }}>
            Active Match Focus ID
            <input value={focusMatchId} onChange={(e) => setFocusMatchId(e.target.value)} placeholder="No active match selected" style={{ ...inputStyle, marginTop: 4 }} />
          </label>
          <label style={{ display: 'block', marginBottom: 10, fontSize: 12, color: castTokens.color.textMuted }}>
            Lower-Third Headline
            <input value={lowerThirdHeadline} onChange={(e) => setLowerThirdHeadline(e.target.value)} placeholder="Enter headline" style={{ ...inputStyle, marginTop: 4 }} />
          </label>
          <label style={{ display: 'block', marginBottom: 10, fontSize: 12, color: castTokens.color.textMuted }}>
            Lower-Third Subline
            <input value={lowerThirdSubline} onChange={(e) => setLowerThirdSubline(e.target.value)} placeholder="Enter subline" style={{ ...inputStyle, marginTop: 4 }} />
          </label>
          <label style={{ display: 'block', marginBottom: 12, fontSize: 12, color: castTokens.color.textMuted }}>
            Ticker Lines (one per line)
            <textarea rows={3} value={tickerText} onChange={(e) => setTickerText(e.target.value)} placeholder="No ticker items configured" style={{ ...inputStyle, marginTop: 4 }} />
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" style={buttonStyle} onClick={() => void publishOverlayState()}>
              Push Overlay State
            </button>
            <button
              type="button"
              style={buttonStyle}
              onClick={() => void publishOverlayState({ lowerThirdVisible: !lowerThirdVisible })}
            >
              {lowerThirdVisible ? 'Hide Lower-Third' : 'Show Lower-Third'}
            </button>
          </div>
        </article>

        <article style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Live Telemetry Feed</h2>
          {currentView?.drama ? (
            <div
              style={{
                marginBottom: 12,
                padding: 10,
                borderRadius: castTokens.radius.md,
                border: `1px solid ${castTokens.color.warning}`,
                background: castTokens.color.canvas,
              }}
            >
              <div style={{ fontSize: 11, textTransform: 'uppercase', color: castTokens.color.warning }}>
                Drama Evaluator ({currentView.drama.rating}) — Impulse {currentView.drama.crowdImpulse}
              </div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{currentView.drama.reason}</div>
            </div>
          ) : null}
          {events.length === 0 ? (
            <p style={{ color: castTokens.color.textMuted, fontSize: 13 }}>No live telemetry events received yet.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
              {events.map((entry) => (
                <li
                  key={entry.id}
                  style={{
                    padding: 8,
                    borderRadius: castTokens.radius.sm,
                    background: castTokens.color.canvas,
                    border: `1px solid ${castTokens.color.border}`,
                    fontSize: 12,
                  }}
                >
                  <div style={{ color: castTokens.color.accent }}>{entry.appId}</div>
                  <div>{entry.summary}</div>
                  <div style={{ color: castTokens.color.textMuted, fontSize: 11 }}>{entry.timestamp}</div>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Snap Replay Clip</h2>
          <label style={{ display: 'block', marginBottom: 10, fontSize: 12, color: castTokens.color.textMuted }}>
            Clip Title
            <input value={clipTitle} onChange={(e) => setClipTitle(e.target.value)} placeholder="Highlight title" style={{ ...inputStyle, marginTop: 4 }} />
          </label>
          <label style={{ display: 'block', marginBottom: 12, fontSize: 12, color: castTokens.color.textMuted }}>
            Duration (seconds)
            <input
              type="number"
              min={1}
              max={600}
              value={clipDurationSec}
              onChange={(e) => setClipDurationSec(Number(e.target.value) || 15)}
              style={{ ...inputStyle, marginTop: 4 }}
            />
          </label>
          <button type="button" style={buttonStyle} onClick={() => void snapReplayClip()}>
            Snap Replay Clip
          </button>
        </article>

        <article style={cardStyle}>
          <h2 style={{ marginTop: 0 }}>Guest Caster Invites</h2>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder="Guest display name" style={inputStyle} />
            <button type="button" style={buttonStyle} onClick={() => void createInvite()}>
              Generate
            </button>
          </div>
          {latestInviteUrl ? (
            <div style={{ marginBottom: 12, padding: 8, background: castTokens.color.canvas, borderRadius: castTokens.radius.sm, fontSize: 12, wordBreak: 'break-all' }}>
              <strong>One-time link:</strong> {latestInviteUrl}
            </div>
          ) : null}
          {invites.length === 0 ? (
            <p style={{ color: castTokens.color.textMuted, fontSize: 13 }}>No guest caster invites issued.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
              {invites.map((inv) => (
                <li
                  key={inv.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 8px',
                    borderRadius: castTokens.radius.sm,
                    background: castTokens.color.canvas,
                    fontSize: 12,
                  }}
                >
                  <div>
                    <div>{inv.display_name}</div>
                    <div style={{ color: castTokens.color.textMuted, fontSize: 11 }}>
                      {inv.revoked_at ? 'Revoked' : `Expires ${new Date(inv.expires_at).toLocaleString()}`}
                    </div>
                  </div>
                  {!inv.revoked_at ? (
                    <button type="button" style={buttonStyle} onClick={() => void revokeInvite(inv.id)}>
                      Revoke
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>
    </main>
  );
}
