// Fernbedienung: kleiner Web-Server im lokalen Netz (WLAN), damit Eingaben auch vom Handy
// oder einem anderen Rechner kommen können. Zugriff nur mit PIN. Keine Verbindung ins Internet.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import dgram from 'node:dgram';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const FILES = new Set(['index.html', 'remote.js', 'remote.css']);

/** IPv4-Adressen dieses Rechners im lokalen Netz. */
export function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

/**
 * Selbsttest: Ist der Server über die Netzwerkadresse erreichbar?
 * Nebenbei löst die ausgehende Verbindung unter macOS 15+ die Abfrage
 * „… möchte Geräte im lokalen Netzwerk finden“ aus, ohne die Handys nicht verbinden können.
 */
export function probe(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

/**
 * Eine harmlose mDNS-Anfrage ins lokale Netz schicken. Unter macOS 15+ erscheint dadurch
 * die Abfrage „… möchte Geräte im lokalen Netzwerk finden“ – erst nach „Erlauben“ erreichen Handys den Scorer.
 */
export function nudgeLocalNetwork() {
  try {
    const header = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]; // eine Frage, PTR-Abfrage
    const name = ['_dcn-scorer', '_tcp', 'local'].flatMap((l) => [l.length, ...Buffer.from(l)]);
    const packet = Buffer.from([...header, ...name, 0, 0, 12, 0, 1]);
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    sock.on('error', () => sock.close());
    sock.send(packet, 5353, '224.0.0.251', () => sock.close());
  } catch { /* egal */ }
}

export function newPin() {
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

const samePin = (a, b) => {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * onCommand(cmd): Befehl vom Handy an die Oberfläche weiterreichen.
 * Liefert { start, stop, broadcast, info }.
 */
export function createRemoteServer({ staticDir, assetsDir, onCommand, port = 4801, pin = newPin() }) {
  const clients = new Set();
  let last = { kind: 'idle' };
  let server = null;

  const handler = (req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(body);
    };
    // Statische Seiten der Fernbedienung (ohne PIN, enthalten keine Daten).
    if (req.method === 'GET' && (url.pathname === '/' || FILES.has(url.pathname.slice(1)))) {
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      return fs.readFile(path.join(staticDir, name), (e, d) => (e ? send(404, 'Nicht gefunden') : send(200, d, TYPES[path.extname(name)])));
    }
    if (req.method === 'GET' && url.pathname === '/logo.png' && assetsDir) {
      return fs.readFile(path.join(assetsDir, 'logo.png'), (e, d) => (e ? send(404, '') : send(200, d, TYPES['.png'])));
    }
    const given = req.headers['x-pin'] ?? url.searchParams.get('pin');
    if (!samePin(given, pin)) return send(403, 'Falsche PIN');

    if (req.method === 'GET' && url.pathname === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(last)}\n\n`);
      clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return undefined;
    }
    if (req.method === 'POST' && url.pathname === '/cmd') {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 2000) req.destroy(); });
      req.on('end', () => {
        let cmd;
        try { cmd = JSON.parse(body); } catch { return send(400, 'Ungültig'); }
        if (!cmd || typeof cmd.type !== 'string') return send(400, 'Ungültig');
        onCommand(cmd);
        return send(200, 'ok');
      });
      return undefined;
    }
    return send(404, 'Nicht gefunden');
  };

  return {
    start() {
      return new Promise((resolve, reject) => {
        server = http.createServer(handler);
        server.once('error', reject);
        server.listen(port, '0.0.0.0', () => resolve(server.address().port));
      });
    },
    stop() {
      for (const c of clients) c.end();
      clients.clear();
      return new Promise((resolve) => (server ? server.close(() => resolve()) : resolve()));
    },
    broadcast(state) {
      last = state;
      const msg = `data: ${JSON.stringify(state)}\n\n`;
      for (const c of clients) c.write(msg);
    },
    info() {
      const p = server?.address()?.port ?? port;
      return { pin, port: p, urls: lanAddresses().map((a) => `http://${a}:${p}`), clients: clients.size };
    },
  };
}
