/**
 * Returns public SunShade Cast web health metadata, with protected relay metrics for authorized internal probes.
 */

const PROCESS_STARTED_AT = Date.now();

interface ProtectedHealthMetrics {
  activeStreams: number | null;
  relayUptimeSec: number | null;
  degradedChannels: string[];
}

function resolveBuildTime(): string {
  const configured = process.env.BUILD_TIME || process.env.NEXT_PUBLIC_BUILD_TIME;
  const timestamp = configured ? Date.parse(configured) : Number.NaN;
  return new Date(Number.isNaN(timestamp) ? PROCESS_STARTED_AT : timestamp).toISOString();
}

function isAuthorized(request: Request): boolean {
  const expected = process.env.INTERNAL_HEALTH_TOKEN;
  if (!expected) return false;
  return request.headers.get('authorization') === `Bearer ${expected}`;
}

async function getProtectedMetrics(): Promise<ProtectedHealthMetrics> {
  const metrics: ProtectedHealthMetrics = { activeStreams: null, relayUptimeSec: null, degradedChannels: [] };
  if (!((process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) && process.env.SUPABASE_SERVICE_ROLE_KEY)) return metrics;

  try {
    const { createServiceRoleClient } = await import('../../../lib/supabase');
    const supabase = createServiceRoleClient();
    const { count, error } = await supabase
      .schema('broadcast')
      .from('v_live_channels')
      .select('id', { count: 'exact', head: true });

    if (error) {
      metrics.degradedChannels.push('broadcast.v_live_channels');
    } else {
      metrics.activeStreams = count ?? 0;
    }
  } catch {
    metrics.degradedChannels.push('supabase_client');
  }

  return metrics;
}

export async function GET(request: Request) {
  const body: Record<string, unknown> = {
    status: 'healthy',
    service: 'sunshade-cast-web',
    buildTime: resolveBuildTime(),
    timestamp: new Date().toISOString(),
  };

  if (isAuthorized(request)) {
    body.metrics = await getProtectedMetrics();
  }

  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
