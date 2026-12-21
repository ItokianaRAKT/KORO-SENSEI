import { createServer, type Server } from 'node:http';

/** Liveness endpoint for hosts that require an HTTP listener: GET /healthz → 200 while `isHealthy()` holds. */
export function startHealthServer(port: number, isHealthy: () => boolean): Server {
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') {
      const ok = isHealthy();
      res.writeHead(ok ? 200 : 503, { 'content-type': 'text/plain' }).end(ok ? 'ok' : 'unhealthy');
      return;
    }
    res.writeHead(404).end();
  }).listen(port);
}
