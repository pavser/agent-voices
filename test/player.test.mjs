import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../core/state.mjs';
import { pickSound, acquireVoice, commandFor } from '../core/player.mjs';

const tmpHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agentvoices-'));

test('pickSound: no folder or only non-audio files gives a phrase', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  assert.deepEqual(pickSound(home, 'done', cfg), { text: 'Готово.' });
  fs.mkdirSync(path.join(home, 'sounds', 'done'), { recursive: true });
  fs.writeFileSync(path.join(home, 'sounds', 'done', 'README.txt'), 'x');
  assert.deepEqual(pickSound(home, 'done', cfg), { text: 'Готово.' });
});

test('pickSound: audio file wins, any case of extension, path with spaces and cyrillic', () => {
  const home = tmpHome();
  const dir = path.join(home, 'sounds', 'done');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'Пеон дело сделано.WAV');
  fs.writeFileSync(file, 'RIFF');
  assert.deepEqual(pickSound(home, 'done', loadConfig(home)), { file });
});

test('pickSound: avoids repeating the last file when there is a choice', () => {
  const home = tmpHome();
  const dir = path.join(home, 'sounds', 'prompt');
  fs.mkdirSync(dir, { recursive: true });
  for (const n of ['a.mp3', 'b.mp3']) fs.writeFileSync(path.join(dir, n), 'x');
  const cfg = loadConfig(home);
  let last = pickSound(home, 'prompt', cfg).file;
  for (let i = 0; i < 10; i++) {
    const next = pickSound(home, 'prompt', cfg).file;
    assert.notEqual(next, last);
    last = next;
  }
});

test('pickSound: tts off and no files gives nothing', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ tts: { enabled: false } }));
  assert.equal(pickSound(home, 'done', loadConfig(home)), null);
});

test('acquireVoice: one voice at a time, low priority gives up, stale lock is taken over', async () => {
  const home = tmpHome();
  const release = await acquireVoice(home, 0);
  assert.equal(typeof release, 'function');
  assert.equal(await acquireVoice(home, 0), null);
  const waited = acquireVoice(home, 2000);
  setTimeout(release, 200);
  const second = await waited;
  assert.equal(typeof second, 'function');
  second();
  fs.writeFileSync(path.join(home, 'state', 'voice.lock'), String(Date.now() - 1));
  const third = await acquireVoice(home, 0);
  assert.equal(typeof third, 'function');
  third();
});

test('pickSound: files listed in events.<key>.muted are skipped', () => {
  const home = tmpHome();
  const dir = path.join(home, 'sounds', 'done');
  fs.mkdirSync(dir, { recursive: true });
  for (const n of ['a.mp3', 'b.mp3']) fs.writeFileSync(path.join(dir, n), 'x');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ events: { done: { muted: ['a.mp3'] } } }));
  const cfg = loadConfig(home);
  for (let i = 0; i < 5; i++) assert.equal(pickSound(home, 'done', cfg).file, path.join(dir, 'b.mp3'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ events: { done: { muted: ['a.mp3', 'b.mp3'] } } }));
  assert.deepEqual(pickSound(home, 'done', loadConfig(home)), { text: 'Готово.' });
});

test('commandFor: Windows uses ffplay or PowerShell, macOS uses afplay and say, volume is master x event', () => {
  const cfg = { volume: 0.5, player: { ffplay: '' }, tts: { voice: 'Microsoft Irina Desktop', macVoice: 'Milena', rate: -1, volume: 100 } };
  const [winCmd, winArgs] = commandFor({ file: 'C:/s/a.m4a' }, cfg, { platform: 'win32', ffplay: null, volume: 0.5 });
  assert.equal(winCmd, 'powershell.exe');
  assert.ok(winArgs.includes('-File') && winArgs.includes('C:/s/a.m4a'));
  assert.equal(winArgs[winArgs.indexOf('-Volume') + 1], '0.5');
  const [ff, ffArgs] = commandFor({ file: 'C:/s/a.m4a' }, cfg, { platform: 'win32', ffplay: 'C:/ff/ffplay.exe', volume: 0.25 });
  assert.equal(ff, 'C:/ff/ffplay.exe');
  assert.equal(ffArgs[ffArgs.indexOf('-volume') + 1], '25');
  const [mac, macArgs] = commandFor({ file: '/s/a.m4a' }, cfg, { platform: 'darwin', ffplay: null, volume: 0.5 });
  assert.equal(mac, 'afplay');
  assert.deepEqual(macArgs, ['-v', '0.5', '/s/a.m4a']);
  const [sh, shArgs] = commandFor({ text: 'Готово.' }, cfg, { platform: 'darwin', ffplay: null, volume: 0.5 });
  assert.equal(sh, '/bin/sh');
  assert.ok(shArgs.includes('Milena') && shArgs.includes('Готово.'));
});
