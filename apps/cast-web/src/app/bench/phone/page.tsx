"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { encodeOpenCastNdjson, type OpenCastFrame } from '@digitalcanopy/cast-core';
import { OPEN_CAST_BROADCAST_CHANNEL, buildPhoneOpenCastFrame } from '../../../lib/phoneSensorBridge';
import { castTokens } from '../../../lib/tokens';

interface MotionPermissionConstructor {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export default function PhoneSensorBenchPage() {
  const [deviceId, setDeviceId] = useState('phone-01');
  const [arenaSlug, setArenaSlug] = useState('main-arena');
  const [wsUrl, setWsUrl] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [sensorStatus, setSensorStatus] = useState<string>('Idle — tap Enable Motion Sensors to begin.');
  const [frameCount, setFrameCount] = useState(0);
  const [lastFrame, setLastFrame] = useState<OpenCastFrame | null>(null);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const orientationRef = useRef<{ alpha: number | null; beta: number | null; gamma: number | null }>({
    alpha: null,
    beta: null,
    gamma: null,
  });
  const motionRef = useRef<{
    ax: number | null;
    ay: number | null;
    az: number | null;
    ra: number | null;
    rb: number | null;
    rg: number | null;
  }>({ ax: null, ay: null, az: null, ra: null, rb: null, rg: null });
  const pendingTriggersRef = useRef<string[]>([]);
  const startTimeRef = useRef<number>(0);

  const emitFrame = useCallback(() => {
    const triggers = pendingTriggersRef.current.splice(0, 16);
    const frame = buildPhoneOpenCastFrame({
      deviceId,
      timestampMs: Math.max(0, performance.now() - startTimeRef.current),
      alphaDeg: orientationRef.current.alpha,
      betaDeg: orientationRef.current.beta,
      gammaDeg: orientationRef.current.gamma,
      accelXMs2: motionRef.current.ax,
      accelYMs2: motionRef.current.ay,
      accelZMs2: motionRef.current.az,
      rotAlphaDegSec: motionRef.current.ra,
      rotBetaDegSec: motionRef.current.rb,
      rotGammaDegSec: motionRef.current.rg,
      ...(triggers.length > 0 ? { triggers } : {}),
    });

    channelRef.current?.postMessage({ arenaSlug, frame });
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(encodeOpenCastNdjson(frame));
    }
    setLastFrame(frame);
    setFrameCount((count) => count + 1);
  }, [arenaSlug, deviceId]);

  useEffect(() => {
    if (!streaming) return;

    startTimeRef.current = performance.now();
    if (typeof BroadcastChannel !== 'undefined') {
      channelRef.current = new BroadcastChannel(OPEN_CAST_BROADCAST_CHANNEL);
    }

    if (wsUrl.trim()) {
      try {
        const socket = new WebSocket(wsUrl.trim());
        socket.onerror = () => {
          setSensorStatus('WebSocket error — streaming locally via BroadcastChannel.');
        };
        wsRef.current = socket;
      } catch {
        queueMicrotask(() => {
          setSensorStatus('Invalid WebSocket URL — streaming locally via BroadcastChannel only.');
        });
      }
    }

    const onOrientation = (event: DeviceOrientationEvent) => {
      orientationRef.current = {
        alpha: event.alpha,
        beta: event.beta,
        gamma: event.gamma,
      };
    };

    const onMotion = (event: DeviceMotionEvent) => {
      motionRef.current = {
        ax: event.acceleration?.x ?? event.accelerationIncludingGravity?.x ?? null,
        ay: event.acceleration?.y ?? event.accelerationIncludingGravity?.y ?? null,
        az: event.acceleration?.z ?? event.accelerationIncludingGravity?.z ?? null,
        ra: event.rotationRate?.alpha ?? null,
        rb: event.rotationRate?.beta ?? null,
        rg: event.rotationRate?.gamma ?? null,
      };
    };

    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('devicemotion', onMotion);
    const interval = window.setInterval(emitFrame, 50); // 20 Hz browser preview

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('devicemotion', onMotion);
      channelRef.current?.close();
      channelRef.current = null;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [emitFrame, streaming, wsUrl]);

  async function enableSensors() {
    if (typeof window === 'undefined') return;
    const hasOrientation = 'DeviceOrientationEvent' in window;
    const hasMotion = 'DeviceMotionEvent' in window;
    if (!hasOrientation && !hasMotion) {
      setSensorStatus('Motion sensors are unavailable on this device. Trigger buttons still emit OpenCastFrame v1 packets.');
      setStreaming(true);
      return;
    }

    try {
      const orientationCtor = window.DeviceOrientationEvent as unknown as MotionPermissionConstructor | undefined;
      if (orientationCtor && typeof orientationCtor.requestPermission === 'function') {
        const res = await orientationCtor.requestPermission();
        if (res !== 'granted') {
          setSensorStatus('Motion sensor permission denied. Trigger buttons remain available.');
          return;
        }
      }
      const motionCtor = window.DeviceMotionEvent as unknown as MotionPermissionConstructor | undefined;
      if (motionCtor && typeof motionCtor.requestPermission === 'function') {
        await motionCtor.requestPermission();
      }
      setSensorStatus('Streaming live DeviceOrientation + DeviceMotion frames (OpenCastFrame v1).');
      setStreaming(true);
    } catch {
      setSensorStatus('Could not request sensor permissions — check HTTPS / browser settings.');
    }
  }

  function queueTrigger(name: string) {
    pendingTriggersRef.current.push(name);
    if (!streaming) {
      setSensorStatus(`Queued trigger "${name}". Start streaming to emit packets.`);
    }
  }

  const inputStyle = {
    width: '100%',
    boxSizing: 'border-box' as const,
    padding: '8px 10px',
    borderRadius: castTokens.radius.sm,
    border: `1px solid ${castTokens.color.border}`,
    background: castTokens.color.canvas,
    color: castTokens.color.textPrimary,
  };

  const buttonStyle = {
    padding: '8px 14px',
    borderRadius: castTokens.radius.sm,
    border: `1px solid ${castTokens.color.borderAccent}`,
    background: castTokens.color.surfaceElevated,
    color: castTokens.color.textPrimary,
    cursor: 'pointer',
    fontWeight: 600,
  };

  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: '32px 24px', color: castTokens.color.textPrimary }}>
      <p style={{ color: castTokens.color.accent, textTransform: 'uppercase', letterSpacing: 2, fontSize: 12 }}>
        Open Cast · Zero-Hardware Bridge
      </p>
      <h1 style={{ marginTop: 4 }}>Smartphone IMU Caster</h1>
      <p style={{ color: castTokens.color.textSecondary }}>{sensorStatus}</p>

      <section
        style={{
          display: 'grid',
          gap: 12,
          padding: 16,
          background: castTokens.color.surface,
          border: `1px solid ${castTokens.color.border}`,
          borderRadius: castTokens.radius.lg,
          marginBottom: 16,
        }}
      >
        <label style={{ fontSize: 12, color: castTokens.color.textMuted }}>
          Device ID
          <input value={deviceId} onChange={(e) => setDeviceId(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <label style={{ fontSize: 12, color: castTokens.color.textMuted }}>
          Target Arena Slug
          <input value={arenaSlug} onChange={(e) => setArenaSlug(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <label style={{ fontSize: 12, color: castTokens.color.textMuted }}>
          Optional Local WebSocket URL (e.g. ws://127.0.0.1:8787)
          <input value={wsUrl} onChange={(e) => setWsUrl(e.target.value)} placeholder="BroadcastChannel only when empty" style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!streaming ? (
            <button type="button" style={buttonStyle} onClick={() => void enableSensors()}>
              Enable Motion Sensors &amp; Stream
            </button>
          ) : (
            <button type="button" style={buttonStyle} onClick={() => setStreaming(false)}>
              Stop Streaming
            </button>
          )}
          <button type="button" style={buttonStyle} onClick={() => queueTrigger('tap_head')}>
            tap_head
          </button>
          <button type="button" style={buttonStyle} onClick={() => queueTrigger('plant')}>
            plant
          </button>
          <button type="button" style={buttonStyle} onClick={() => queueTrigger('btn_1')}>
            btn_1
          </button>
        </div>
      </section>

      <section
        style={{
          padding: 16,
          background: castTokens.color.surface,
          border: `1px solid ${castTokens.color.border}`,
          borderRadius: castTokens.radius.lg,
          fontSize: 13,
        }}
      >
        <div style={{ marginBottom: 8, color: castTokens.color.textMuted }}>
          Frames emitted: <strong style={{ color: castTokens.color.textPrimary }}>{frameCount}</strong>
        </div>
        <pre style={{ margin: 0, overflowX: 'auto', color: castTokens.color.textSecondary }}>
          {lastFrame ? JSON.stringify(lastFrame, null, 2) : 'No frames emitted yet.'}
        </pre>
      </section>
    </main>
  );
}
