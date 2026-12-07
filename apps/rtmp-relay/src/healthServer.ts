import { createServer, type Server } from 'node:http';
import type { RelayTelemetry } from './relayManager.js';

const PROCESS_STARTED_AT = Date.now();

function resolveBuildTime(): string {
  const configured = process.env.BUILD_TIME;
  const timestamp = configured ? Date.parse(configured) : Number.NaN;
  return new Date(Number.isNaN(timestamp) ? PROCESS_STARTED_AT : timestamp).toISOString();
}

function isAuthorized(authorization: string | undefined): boolean {
  const expected = process.env.INTERNAL_HEALTH_TOKEN;
  return Boolean(expected && authorization === `Bearer ${expected}`);
}

export function createHealthServer(getTelemetry: () => RelayTelemetry): Server {
  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (request.method !== 'GET' || url.pathname !== '/api/health') {
      response.writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store, no-cache, must-revalidate' });
      response.end(JSON.stringify({ error: 'not_found' }));
      return;
    }

    const body: Record<string, unknown> = {
      status: 'healthy',
      service: 'sunshade-cast-relay',
      buildTime: resolveBuildTime(),
      timestamp: new Date().toISOString(),
    };
    if (isAuthorized(request.headers.authorization)) body.metrics = getTelemetry();

    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store, no-cache, must-revalidate' });
    response.end(JSON.stringify(body));
  });
}

export function startHealthServer(getTelemetry: () => RelayTelemetry, port = Number(process.env.RTMP_RELAY_HEALTH_PORT || 8080)): Server {
  const server = createHealthServer(getTelemetry);
  server.listen(port, '0.0.0.0');
  return server;
}
