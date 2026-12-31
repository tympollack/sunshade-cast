import {
  lowerThirdSchema,
  tickerItemSchema,
  type LowerThirdState,
  type OverlayState,
  type TickerItem,
} from '@digitalcanopy/cast-core';

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Merges an updated `overlay_state` into an existing `broadcast.sessions.telemetry`
 * JSON object without discarding unrelated keys such as `game_event` metrics.
 */
export function mergeSessionTelemetryOverlay(existingTelemetry: unknown, overlayState: OverlayState): Record<string, unknown> {
  return {
    ...asRecord(existingTelemetry),
    overlay_state: overlayState,
  };
}

/**
 * Formats structured ticker items (preserving `[TAG] ` prefix) for the textarea editor.
 */
export function formatTickerForEditor(items: TickerItem[]): string {
  return items.map((item) => (item.tag ? `[${item.tag}] ${item.label}` : item.label)).join('\n');
}

/**
 * Parses textarea lines back into structured `TickerItem[]`, preserving `[TAG] ` prefixes.
 */
export function parseTickerFromEditor(text: string): TickerItem[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const tagged = /^\[([^\]]{1,32})\]\s*(.+)$/.exec(line);
      if (tagged?.[1] && tagged[2]) {
        return { id: `ticker-${index}`, tag: tagged[1].trim(), label: tagged[2].trim() };
      }
      return { id: `ticker-${index}`, label: line };
    });
}

export function extractTickerItems(payload: Record<string, unknown>): TickerItem[] {
  const raw = Array.isArray(payload.ticker) ? payload.ticker : [];
  const items: TickerItem[] = [];
  for (const entry of raw) {
    const parsed = tickerItemSchema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

export type OverlayPatchAction =
  | { type: 'toggle_lower_third'; visible: boolean; defaultAccent?: string }
  | {
      type: 'save_controls';
      appId: string;
      focusMatchId: string;
      lowerThird: LowerThirdState;
      tickerText?: string;
      tickerDirty: boolean;
    };

/**
 * Produces the next canonical `OverlayState` while preserving unrelated fields
 * (especially top-level `presence`, existing `ticker` items/tags, `match`, and `drama`).
 */
export function buildNextOverlayState(current: OverlayState | null, action: OverlayPatchAction, nowIso = new Date().toISOString()): OverlayState {
  const basePayload = { ...(current?.payload ?? {}) };
  const basePresence = current?.presence ?? null;
  const nextRevision = (current?.revision ?? 0) + 1;

  if (action.type === 'toggle_lower_third') {
    const parsedExisting = lowerThirdSchema.safeParse(basePayload.lowerThird);
    const existingLowerThird: LowerThirdState = parsedExisting.success
      ? parsedExisting.data
      : { visible: false, headline: '', subline: '', accent: action.defaultAccent ?? '#38bdf8' };

    return {
      app_id: current?.app_id ?? 'dart-up',
      revision: nextRevision,
      updated_at: nowIso,
      payload: {
        ...basePayload,
        lowerThird: {
          ...existingLowerThird,
          visible: action.visible,
        },
      },
      presence: basePresence,
    };
  }

  const nextPayload: Record<string, unknown> = {
    ...basePayload,
    lowerThird: action.lowerThird,
  };

  if (action.focusMatchId.trim()) {
    nextPayload.activeMatchId = action.focusMatchId.trim();
  }

  if (action.tickerDirty && action.tickerText !== undefined) {
    nextPayload.ticker = parseTickerFromEditor(action.tickerText);
  }

  return {
    app_id: action.appId.trim() || current?.app_id || 'dart-up',
    revision: nextRevision,
    updated_at: nowIso,
    payload: nextPayload,
    presence: basePresence,
  };
}
