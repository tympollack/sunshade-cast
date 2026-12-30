import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  guestInviteCreateRequestSchema,
  lowerThirdSchema,
  overlayStateSchema,
  routeOverlayStateByAppId,
  scoreboardSchema,
} from '@digitalcanopy/cast-core';
import {
  buildNextOverlayState,
  formatTickerForEditor,
  mergeSessionTelemetryOverlay,
  parseTickerFromEditor,
} from '@cast-web/lib/overlayEditor';

const NOW = '2026-12-30T20:00:00.000Z';

describe('overlay state routing and console schemas', () => {
  it('routes dart-up Drama Evaluator payloads into a normalized view', () => {
    const fixture = JSON.parse(readFileSync(new URL('../fixtures/sample-overlay-state.json', import.meta.url), 'utf8'));
    const state = overlayStateSchema.parse(fixture);
    const view = routeOverlayStateByAppId(state);

    expect(view.appId).toBe('dart-up');
    expect(view.focusMatchId).toBe('match_tenant0_dartup_0042');
    expect(view.scoreboard?.homeScore).toBe(241);
    expect(view.scoreboard?.awayScore).toBe(238);
    expect(view.scoreboard?.hint).toBe('double 16');
    expect(view.drama?.rating).toBe('high');
    expect(view.drama?.crowdImpulse).toBe(91);
  });

  it('routes puk-huk, wsw, and custom game app_ids generically', () => {
    for (const appId of ['puk-huk', 'wsw', 'maker-bench']) {
      const state = overlayStateSchema.parse({
        app_id: appId,
        revision: 3,
        updated_at: NOW,
        payload: {
          scoreboard: {
            matchId: `${appId}-m1`,
            homeLabel: 'Alpha',
            awayLabel: 'Beta',
            homeScore: 7,
            awayScore: 5,
          },
          lowerThird: {
            visible: true,
            headline: 'Finals',
            subline: 'Live feed',
            accent: '#38bdf8',
          },
          ticker: [{ id: 't1', label: 'Next match in 5m', tag: 'INFO' }],
        },
        presence: null,
      });

      const view = routeOverlayStateByAppId(state);
      expect(view.appId).toBe(appId);
      expect(view.focusMatchId).toBe(`${appId}-m1`);
      expect(view.lowerThird?.visible).toBe(true);
      expect(view.ticker).toHaveLength(1);
    }
  });

  it('validates lower-third, scoreboard, and guest invite request schemas', () => {
    expect(lowerThirdSchema.parse({ visible: true, headline: 'Live', subline: 'Now', accent: '#0ea5e9' }).visible).toBe(true);
    expect(lowerThirdSchema.safeParse({ accent: 'blue' }).success).toBe(false);
    expect(scoreboardSchema.parse({ homeScore: 1, awayScore: 2 }).homeLabel).toBe('Home');

    const invite = guestInviteCreateRequestSchema.parse({
      displayName: 'Co-Caster',
      permissions: ['overlay_control', 'clip_create'],
    });
    expect(invite.expiresInMinutes).toBe(240);
    expect(guestInviteCreateRequestSchema.safeParse({ displayName: 'Bad', permissions: [] }).success).toBe(false);
  });

  it('preserves existing ticker tags, presence track, and unrelated session telemetry on overlay updates', () => {
    const existing = overlayStateSchema.parse({
      app_id: 'dart-up',
      revision: 10,
      updated_at: NOW,
      payload: {
        lowerThird: { visible: true, headline: 'Final', subline: 'Game 3', accent: '#38bdf8' },
        ticker: [{ id: 'promo-1', tag: 'PROMO', label: 'Watch live finals' }],
        customFlag: 'keep-me',
      },
      presence: {
        mode: 'webrtc_pip',
        trackId: 'track-1',
        channelId: '11111111-1111-4111-8111-111111111111',
        enabled: true,
        zIndex: 20,
        peerConnectionId: 'pc-1',
        compositingSlot: 'bottom-right',
        widthPercent: 22,
      },
    });

    const toggled = buildNextOverlayState(existing, { type: 'toggle_lower_third', visible: false }, NOW);
    expect(toggled.revision).toBe(11);
    expect((toggled.payload.lowerThird as { visible: boolean }).visible).toBe(false);
    expect(toggled.payload.ticker).toEqual([{ id: 'promo-1', tag: 'PROMO', label: 'Watch live finals' }]);
    expect(toggled.payload.customFlag).toBe('keep-me');
    expect(toggled.presence).toEqual(existing.presence);

    const formatted = formatTickerForEditor([{ id: 'promo-1', tag: 'PROMO', label: 'Watch live finals' }]);
    expect(formatted).toBe('[PROMO] Watch live finals');
    expect(parseTickerFromEditor(formatted)).toEqual([{ id: 'ticker-0', tag: 'PROMO', label: 'Watch live finals' }]);

    const mergedTelemetry = mergeSessionTelemetryOverlay(
      { game_event: { type: 'checkout' }, viewer_peak: 42 },
      toggled,
    );
    expect(mergedTelemetry.game_event).toEqual({ type: 'checkout' });
    expect(mergedTelemetry.viewer_peak).toBe(42);
    expect(mergedTelemetry.overlay_state).toEqual(toggled);
  });
});
