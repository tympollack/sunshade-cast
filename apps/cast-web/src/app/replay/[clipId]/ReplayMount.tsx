"use client";

import { useEffect, useRef } from 'react';
import { mountReplayViewer, type ReplayViewerHandle } from '@digitalcanopy/replay-viewer';

interface ReplayMountProps {
  clipId: string;
  baseUrl: string;
  replayKey?: string;
  replayUrl?: string;
}

export function ReplayMount({ clipId, baseUrl, replayKey, replayUrl }: ReplayMountProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let handle: ReplayViewerHandle | null = null;
    let cancelled = false;
    const target = containerRef.current;
    if (!target) return;

    mountReplayViewer(target, {
      clipId,
      baseUrl,
      ...(replayKey ? { replayKey } : {}),
      ...(replayUrl ? { replayUrl } : {}),
      autoplay: false,
    })
      .then((viewer) => {
        if (cancelled) viewer.destroy();
        else handle = viewer;
      })
      .catch(() => {
        if (target) target.textContent = 'Replay is unavailable.';
      });

    return () => {
      cancelled = true;
      handle?.destroy();
    };
  }, [clipId, baseUrl, replayKey, replayUrl]);

  return <div ref={containerRef} style={{ minHeight: 320 }} />;
}
