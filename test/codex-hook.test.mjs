import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const VOICES = new URL('../core/voices.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A home where the voice is busy for a minute: a foreground hook would wait seconds for it.
function busyHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'av-codex-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ tts: { enabled: false }, notifications: { enabled: false }, events: { interrupt: { enabled: true }, goodbye: { enabled: true } } }));
  for (const event of ['done', 'interrupt', 'goodbye']) {
    fs.mkdirSync(path.join(home, 'sounds', event), { recursive: true });
    fs.writeFileSync(path.join(home, 'sounds', event, 'x.wav'), 'RIFF');
  }
  fs.mkdirSync(path.join(home, 'state'), { recursive: true });
  fs.writeFileSync(path.join(home, 'state', 'voice.lock'), String(Date.now() + 60000));
  return home;
}

function runHook(home, mode, payload) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, [VOICES, mode], { env: { ...process.env, AGENT_VOICES_HOME: home }, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('exit', (code) => resolve({ code, out, ms: Date.now() - started }));
    child.stdin.end(JSON.stringify(payload));
  });
}

async function waitForLog(home, needle) {
  const log = path.join(home, 'voices.log');
  let text = '';
  for (let i = 0; i < 40 && !text.includes(needle); i++) {
    await sleep(250);
    text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  }
  return text;
}

for (const [hookName, event] of [['Interrupt', 'interrupt'], ['SessionEnd', 'goodbye']]) {
  test(`Codex ${hookName} (capped at 1-3 s) hands the sound to a background process and returns at once`, async () => {
    const home = busyHome();
    const r = await runHook(home, 'codex', { hook_event_name: hookName, session_id: 'c1', reason: 'other', cwd: 'C:\\work\\api' });
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
    assert.ok(r.ms < 1500, `hook took ${r.ms} ms`);
    const text = await waitForLog(home, 'busy, dropped');
    assert.match(text, new RegExp(`codex ${event}`));
    assert.match(text, /busy, dropped/, 'the background process reached the player');
  });
}

test('Codex Stop keeps its sound in the hook process (it has time, and survives a process-tree kill)', async () => {
  const home = busyHome();
  const r = await runHook(home, 'codex', { hook_event_name: 'Stop', session_id: 'c2', cwd: 'C:\\work\\api' });
  assert.equal(r.code, 0);
  assert.ok(r.ms >= 2500, `hook returned after ${r.ms} ms, it should have waited for the voice`);
  assert.match(fs.readFileSync(path.join(home, 'voices.log'), 'utf8'), /codex done[\s\S]*busy, dropped/);
});
