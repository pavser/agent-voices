// The settings page on http://127.0.0.1. Only this machine can reach it, and every API call must
// carry the token the page was served with, so other web pages cannot change your settings.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRpc } from './rpc.mjs';

const PAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'settings.html');
const MAX_BODY = 30 * 1024 * 1024;

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// opts: { port = 47821 (0 = any), onActivity }
export function startServer(home, { port = 47821, onActivity = () => {} } = {}) {
  const token = crypto.randomBytes(18).toString('hex');
  const server = http.createServer(async (req, res) => {
    onActivity();
    const { port: actual } = server.address();
    const allowedHosts = new Set([`127.0.0.1:${actual}`, `localhost:${actual}`]);
    if (!allowedHosts.has(req.headers.host)) return send(res, 403, { error: 'forbidden host' });
    const url = new URL(req.url, `http://127.0.0.1:${actual}`);
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const html = fs.readFileSync(PAGE, 'utf8').replace('__AGENT_VOICES_TOKEN__', token);
      return send(res, 200, html, 'text/html; charset=utf-8');
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      if (req.headers['x-token'] !== token) return send(res, 403, { error: 'bad token' });
      try {
        const raw = await readBody(req);
        const params = raw ? JSON.parse(raw) : {};
        return send(res, 200, await handleRpc(home, url.pathname.slice(5), params));
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }
    return send(res, 404, { error: 'not found' });
  });
  const listen = (p) =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(p, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  return listen(port)
    .catch((e) => (port !== 0 && e.code === 'EADDRINUSE' ? listen(0) : Promise.reject(e)))
    .then(() => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      return {
        origin,
        token,
        url: `${origin}/`,
        close: () => new Promise((r) => server.close(() => r())),
      };
    });
}
