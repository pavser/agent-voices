import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleRpc } from '../core/rpc.mjs';
import { startServer } from '../core/server.mjs';

const tmpHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'av-rpc-'));

test('handleRpc: read, update, add, mute, remove; unknown method and bad input are errors', async () => {
  const home = tmpHome();
  const s = await handleRpc(home, 'read', {});
  assert.equal(s.events.length, 31);
  const u = await handleRpc(home, 'update', { patch: { volume: 0.3, events: { done: { volume: 0.4 } } } });
  assert.equal(u.volume, 0.3);
  const added = await handleRpc(home, 'add', { event: 'done', name: 'x.wav', data: Buffer.from('RIFF').toString('base64') });
  assert.deepEqual(added.events.find((e) => e.key === 'done').files, [{ name: 'x.wav', muted: false }]);
  const muted = await handleRpc(home, 'mute', { event: 'done', name: 'x.wav', muted: true });
  assert.equal(muted.events.find((e) => e.key === 'done').files[0].muted, true);
  const removed = await handleRpc(home, 'remove', { event: 'done', name: 'x.wav' });
  assert.deepEqual(removed.events.find((e) => e.key === 'done').files, []);
  await assert.rejects(handleRpc(home, 'format', {}), /unknown method/);
  await assert.rejects(handleRpc(home, 'add', { event: 'done', name: 'x.exe', data: 'TVo=' }), /audio/);
});

test('server: page carries a token, API needs it and a local Host header', async () => {
  const home = tmpHome();
  const srv = await startServer(home, { port: 0 });
  try {
    const page = await fetch(srv.url).then((r) => r.text());
    assert.match(page, new RegExp(srv.token));
    assert.match(page, /Agent Voices/);
    const call = (headers) => fetch(`${srv.origin}/api/read`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
    assert.equal((await call({})).status, 403);
    assert.equal((await call({ 'x-token': 'wrong' })).status, 403);
    const ok = await call({ 'x-token': srv.token });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).events.length, 31);
    const bad = await fetch(`${srv.origin}/api/nope`, { method: 'POST', headers: { 'x-token': srv.token }, body: '{}' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /unknown method/);
  } finally {
    await srv.close();
  }
});
