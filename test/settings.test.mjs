import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSettings, updateSettings, setFileMuted, addSound, removeSound } from '../core/settings.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const b64 = (s) => Buffer.from(s).toString('base64');

test('readSettings: every event with title, switch, volume, phrases and files; packs listed', () => {
  const home = tmp('av-home-');
  const packs = tmp('av-packs-');
  fs.mkdirSync(path.join(packs, 'p1'));
  fs.writeFileSync(path.join(packs, 'p1', 'pack.json'), JSON.stringify({ id: 'p1', title: 'Пак 1', description: 'd', map: {}, phrases: {} }));
  fs.mkdirSync(path.join(home, 'sounds', 'done'), { recursive: true });
  fs.writeFileSync(path.join(home, 'sounds', 'done', 'a.m4a'), 'x');
  fs.writeFileSync(path.join(home, 'sounds', 'done', 'README.txt'), 'x');
  const s = readSettings(home, { packsDir: packs });
  assert.equal(s.events.length, 31);
  const done = s.events.find((e) => e.key === 'done');
  assert.deepEqual(
    { title: done.title, enabled: done.enabled, volume: done.volume, phrases: done.phrases, files: done.files },
    { title: 'Закончил', enabled: true, volume: 1, phrases: ['Готово.'], files: [{ name: 'a.m4a', muted: false }] },
  );
  assert.equal(s.volume, 0.8);
  assert.deepEqual(s.packs, [{ id: 'p1', title: 'Пак 1', description: 'd' }]);
  assert.equal(s.pack, null);
});

test('updateSettings: validated patch merged into config.json, other keys kept', () => {
  const home = tmp('av-home-');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ custom: 1, events: { push: { phrases: ['Вперёд'] } } }));
  const s = updateSettings(home, {
    volume: 0.4,
    tts: { enabled: false, voice: 'Microsoft Pavel' },
    events: { done: { enabled: false, volume: 0.5 }, nope: { enabled: false }, prompt: { volume: 3, phrases: 'x' } },
  });
  assert.equal(s.volume, 0.4);
  assert.equal(s.tts.enabled, false);
  const ev = (k) => s.events.find((e) => e.key === k);
  assert.equal(ev('done').enabled, false);
  assert.equal(ev('done').volume, 0.5);
  assert.equal(ev('prompt').volume, 1);
  assert.deepEqual(ev('push').phrases, ['Вперёд']);
  const raw = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  assert.equal(raw.custom, 1);
  assert.equal(raw.events.nope, undefined);
  assert.equal(raw.events.prompt, undefined);
});

test('updateSettings: invalid master volume is ignored', () => {
  const home = tmp('av-home-');
  assert.equal(updateSettings(home, { volume: 'max' }).volume, 0.8);
  assert.equal(updateSettings(home, { volume: -1 }).volume, 0.8);
});

test('sounds: add audio only, names stay inside the event folder, remove goes to trash, mute per file', () => {
  const home = tmp('av-home-');
  assert.equal(addSound(home, 'done', '../../evil.wav', b64('RIFF')), 'evil.wav');
  assert.ok(fs.existsSync(path.join(home, 'sounds', 'done', 'evil.wav')));
  assert.throws(() => addSound(home, 'done', 'run.exe', b64('MZ')), /audio/);
  assert.throws(() => addSound(home, 'nope', 'a.wav', b64('x')), /event/);
  setFileMuted(home, 'done', 'evil.wav', true);
  let done = readSettings(home).events.find((e) => e.key === 'done');
  assert.deepEqual(done.files, [{ name: 'evil.wav', muted: true }]);
  setFileMuted(home, 'done', 'evil.wav', false);
  removeSound(home, 'done', 'evil.wav');
  done = readSettings(home).events.find((e) => e.key === 'done');
  assert.deepEqual(done.files, []);
  assert.ok(fs.existsSync(path.join(home, 'trash', 'done', 'evil.wav')));
  assert.throws(() => removeSound(home, 'done', '../config.json'), /not found/);
});
