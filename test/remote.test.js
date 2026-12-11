import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRemoteServer } from '../src/main/remote.js';

test('Fernbedienung: PIN-Schutz, Befehle und Status', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>ok');
  const got = [];
  const srv = createRemoteServer({ staticDir: dir, onCommand: (c) => got.push(c), port: 0, pin: '1234' });
  const port = await srv.start();
  const base = `http://127.0.0.1:${port}`;
  try {
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/cmd`, { method: 'POST', body: '{"type":"undo"}' })).status, 403);
    assert.equal((await fetch(`${base}/cmd`, { method: 'POST', headers: { 'x-pin': '9999' }, body: '{"type":"undo"}' })).status, 403);
    assert.equal((await fetch(`${base}/cmd`, { method: 'POST', headers: { 'x-pin': '1234' }, body: '{"type":"visit","score":60}' })).status, 200);
    assert.deepEqual(got, [{ type: 'visit', score: 60 }]);
    assert.notEqual((await fetch(`${base}/package.json`)).status, 200);
    srv.broadcast({ kind: 'game', n: 1 });
    const ctrl = new AbortController();
    const res = await fetch(`${base}/events?pin=1234`, { signal: ctrl.signal });
    const reader = res.body.getReader();
    const { value } = await reader.read();
    assert.match(new TextDecoder().decode(value), /"kind":"game"/);
    ctrl.abort();
  } finally {
    await srv.stop();
  }
});

test('Selbsttest der Erreichbarkeit', async () => {
  const { probe } = await import('../src/main/remote.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-'));
  fs.writeFileSync(path.join(dir, 'index.html'), 'ok');
  const srv = createRemoteServer({ staticDir: dir, onCommand: () => {}, port: 0, pin: '1111' });
  const port = await srv.start();
  try {
    assert.equal(await probe(`http://127.0.0.1:${port}/`), true);
    assert.equal(await probe('http://127.0.0.1:1/'), false);
  } finally { await srv.stop(); }
});
