import { overlayStateSchema } from '@digitalcanopy/cast-core';
import { authorizeOverlayOrConsoleRead } from '../../../../../../lib/authGuard';
import { subscribeOverlayUpdates } from '../../../../../../lib/overlayEventBus';
import { createServiceRoleClient } from '../../../../../../lib/supabase';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ channelSlug: string }>;
}

function formatSseEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function GET(request: Request, context: RouteContext) {
  const { channelSlug } = await context.params;

  let auth;
  try {
    auth = await authorizeOverlayOrConsoleRead(request, channelSlug);
  } catch {
    return new Response(JSON.stringify({ error: 'Overlay stream auth is not configured.' }), {
      status: 503,
      headers: { 'content-type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  if (!auth.ok) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { 'content-type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  let cleanupFns: Array<() => void> = [];

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const safeEnqueue = (chunk: Uint8Array) => {
        if (closed) return;
        try {
          controller.enqueue(chunk);
        } catch {
          closed = true;
        }
      };

      const shutdown = () => {
        if (closed) return;
        closed = true;
        for (const fn of cleanupFns) fn();
        cleanupFns = [];
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      };

      request.signal.addEventListener('abort', shutdown, { once: true });

      const unsubBus = subscribeOverlayUpdates(channelSlug, (overlayState) => {
        safeEnqueue(formatSseEvent('overlay', { source: 'bus', overlayState }));
      });
      cleanupFns.push(unsubBus);

      const keepAlive = setInterval(() => {
        safeEnqueue(new TextEncoder().encode(': keepalive\n\n'));
      }, 15_000);
      cleanupFns.push(() => clearInterval(keepAlive));

      try {
        const supabase = createServiceRoleClient();
        const { data: channel, error } = await supabase
          .schema('broadcast')
          .from('channels')
          .select('id,overlay_state')
          .eq('slug', channelSlug)
          .maybeSingle();

        if (error) {
          safeEnqueue(formatSseEvent('error', { message: 'Unable to load channel overlay snapshot.' }));
          return;
        }

        if (!channel) {
          safeEnqueue(formatSseEvent('error', { message: 'Broadcast channel not found.' }));
          return;
        }

        const channelId = String(channel.id);
        safeEnqueue(formatSseEvent('snapshot', { channelId, overlayState: channel.overlay_state ?? null }));

        const rtChannel = supabase
          .channel(`sse-overlay:${channelId}:${Date.now()}`)
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'broadcast', table: 'channels', filter: `id=eq.${channelId}` },
            (payload) => {
              const raw = (payload.new as { overlay_state?: unknown } | undefined)?.overlay_state;
              const parsed = overlayStateSchema.safeParse(raw);
              if (parsed.success) {
                safeEnqueue(formatSseEvent('overlay', { source: 'channel', overlayState: parsed.data }));
              }
            },
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'broadcast', table: 'sessions', filter: `channel_id=eq.${channelId}` },
            (payload) => {
              const telemetry = (payload.new as { telemetry?: { overlay_state?: unknown } } | undefined)?.telemetry;
              const parsed = overlayStateSchema.safeParse(telemetry?.overlay_state);
              if (parsed.success) {
                safeEnqueue(formatSseEvent('overlay', { source: 'session', overlayState: parsed.data }));
              }
            },
          )
          .subscribe();

        cleanupFns.push(() => {
          void supabase.removeChannel(rtChannel);
        });
      } catch {
        safeEnqueue(formatSseEvent('error', { message: 'Overlay realtime backend is not configured.' }));
      }
    },
    cancel() {
      for (const fn of cleanupFns) fn();
      cleanupFns = [];
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
}
