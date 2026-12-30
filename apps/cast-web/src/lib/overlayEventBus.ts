import type { OverlayState } from '@digitalcanopy/cast-core';

type OverlayListener = (state: OverlayState) => void;

const listenersBySlug = new Map<string, Set<OverlayListener>>();

export function publishOverlayUpdate(channelSlug: string, state: OverlayState): void {
  const listeners = listenersBySlug.get(channelSlug);
  if (!listeners || listeners.size === 0) return;
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
      // Ignore individual broken SSE subscriber callbacks.
    }
  }
}

export function subscribeOverlayUpdates(channelSlug: string, listener: OverlayListener): () => void {
  let listeners = listenersBySlug.get(channelSlug);
  if (!listeners) {
    listeners = new Set();
    listenersBySlug.set(channelSlug, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners?.delete(listener);
    if (listeners && listeners.size === 0) {
      listenersBySlug.delete(channelSlug);
    }
  };
}
