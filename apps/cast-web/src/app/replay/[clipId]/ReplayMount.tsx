"use client";

import { useEffect, useRef } from 'react';
import { mountReplayViewer, type ReplayViewerHandle } from '@digitalcanopy/replay-viewer';

export function ReplayMount({ clipId, baseUrl }: { clipId: string; baseUrl: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let handle: ReplayViewerHandle | null = null;
    let cancelled = false;
    if (!containerRef.current) return;

    mountReplayViewer(containerRef.current, { clipId, baseUrl, autoplay: false })
      .then((viewer) => {
        if (cancelled) viewer.destroy();
        else handle = viewer;
      })
      .catch(() => {
        if (containerRef.current) containerRef.current.textContent = 'Replay is unavailable.';
      });

    return () => {
      cancelled = true;
      handle?.destroy();
    };
  }, [clipId, baseUrl]);

  return <div ref={containerRef} style={{ minHeight: 320 }} />;
}
