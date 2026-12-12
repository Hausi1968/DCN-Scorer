import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/main/store.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dcn-store-'));

test('Speichern und Laden, Sicherung bei beschädigter Datei', () => {
  const dir = tmp();
  const store = createStore(dir);
  store.save('session', { a: 1 });
  store.save('session', { a: 2 });
  assert.deepEqual(store.load('session'), { a: 2 });
  fs.writeFileSync(path.join(dir, 'session.json'), '{"a": ');
  assert.deepEqual(store.load('session'), { a: 1 }, 'nimmt die Sicherung');
  store.save('session', null);
  assert.equal(fs.existsSync(path.join(dir, 'session.json')), false);
  assert.equal(store.load('unbekannt'), null);
});

test('Archiv: eine Datei pro Spiel, keine fremden Pfade', () => {
  const store = createStore(tmp());
  store.archive('2026-12-11T15-00-00-000Z-liga', { ok: true });
  assert.deepEqual(store.listArchive(), ['2026-12-11T15-00-00-000Z-liga.json']);
  assert.throws(() => store.archive('../x', {}));
  assert.throws(() => store.save('../x', {}));
});
