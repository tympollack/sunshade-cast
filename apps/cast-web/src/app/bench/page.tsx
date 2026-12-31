"use client";

import { useEffect, useState } from 'react';
import { decodeOpenCastNdjsonLine, type OpenCastFrame } from '@digitalcanopy/cast-core';
import { OPEN_CAST_BROADCAST_CHANNEL, type OpenCastBroadcastEnvelope } from '../../lib/phoneSensorBridge';
import { castTokens } from '../../lib/tokens';

interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}

export default function OpenCastBenchPage() {
  const [frames, setFrames] = useState<Array<{ arenaSlug: string; frame: OpenCastFrame }>>([]);
  const [malformedCount, setMalformedCount] = useState(0);
  const [serialStatus, setSerialStatus] = useState('Listening on BroadcastChannel (open /bench/phone to stream).');

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(OPEN_CAST_BROADCAST_CHANNEL);
    channel.onmessage = (event: MessageEvent<OpenCastBroadcastEnvelope>) => {
      const payload = event.data;
      if (!payload?.frame) return;
      setFrames((prev) => [payload, ...prev.slice(0, 19)]);
    };
    return () => {
      channel.close();
    };
  }, []);

  async function connectWebSerial() {
    const nav = navigator as Navigator & { serial?: { requestPort(): Promise<SerialPortLike> } };
    if (!nav.serial) {
      setSerialStatus('WebSerial is not supported in this browser. Use Chromium or /bench/phone.');
      return;
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      if (!port.readable) return;
      setSerialStatus('Connected to WebSerial at 115200 baud.');
      const reader = port.readable.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const decoded = decodeOpenCastNdjsonLine(line);
          if (decoded.ok) {
            setFrames((prev) => [{ arenaSlug: 'webserial', frame: decoded.frame }, ...prev.slice(0, 19)]);
          } else {
            setMalformedCount((c) => c + 1);
          }
        }
      }
    } catch {
      setSerialStatus('WebSerial connection cancelled or failed.');
    }
  }

  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '32px 24px', color: castTokens.color.textPrimary }}>
      <p style={{ color: castTokens.color.accent, textTransform: 'uppercase', letterSpacing: 2, fontSize: 12 }}>
        Open Cast Wire Protocol v1
      </p>
      <h1 style={{ marginTop: 4 }}>Maker Telemetry Bench</h1>
      <p style={{ color: castTokens.color.textSecondary }}>{serialStatus}</p>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 16 }}>
        <button
          type="button"
          onClick={() => void connectWebSerial()}
          style={{
            padding: '8px 14px',
            borderRadius: castTokens.radius.sm,
            border: `1px solid ${castTokens.color.borderAccent}`,
            background: castTokens.color.surfaceElevated,
            color: castTokens.color.textPrimary,
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          Connect WebSerial (115200)
        </button>
        <span style={{ fontSize: 12, color: castTokens.color.textMuted }}>Malformed lines: {malformedCount}</span>
      </div>

      {frames.length === 0 ? (
        <p style={{ color: castTokens.color.textMuted }}>No OpenCastFrame v1 packets received yet.</p>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {frames.map((entry, idx) => (
            <pre
              key={`${entry.frame.id}-${entry.frame.t}-${idx}`}
              style={{
                margin: 0,
                padding: 12,
                borderRadius: castTokens.radius.md,
                background: castTokens.color.surface,
                border: `1px solid ${castTokens.color.border}`,
                fontSize: 12,
                overflowX: 'auto',
              }}
            >
              {`[${entry.arenaSlug}] ${JSON.stringify(entry.frame)}`}
            </pre>
          ))}
        </div>
      )}
    </main>
  );
}
