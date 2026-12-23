/**
 * NFR-02: creates the web server. With a certificate it is HTTPS that
 * accepts TLS 1.3 only (older TLS versions are refused during the handshake);
 * without one it is plain HTTP for development on this computer.
 */
import http from 'node:http';
import https from 'node:https';
import type { RequestListener } from 'node:http';

export function createWebServer(app: RequestListener, tls?: { cert: string | Buffer; key: string | Buffer }): http.Server | https.Server {
  if (!tls) return http.createServer(app);
  return https.createServer({ cert: tls.cert, key: tls.key, minVersion: 'TLSv1.3' }, app);
}
