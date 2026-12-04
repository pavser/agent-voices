import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CONFIG } from '../core/catalog.mjs';
import { decide } from '../core/dispatch.mjs';
import { describeNote, notifyCommand } from '../core/notify.mjs';
import { readSettings, updateSettings } from '../core/settings.mjs';
import { loadConfig } from '../core/state.mjs';

const tmpHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'av-note-'));
const DAY = new Date(2026, 11, 5, 14, 0, 0).getTime();

test('catalog: notifications on, and on by default only for events that need a look', () => {
  assert.equal(DEFAULT_CONFIG.notifications.enabled, true);
  const on = Object.entries(DEFAULT_CONFIG.events).filter(([, e]) => e.notify).map(([k]) => k).sort();
  assert.deepEqual(on, ['all_done', 'auth', 'danger', 'done', 'done_long', 'error', 'idle', 'limit', 'permission', 'plan', 'question', 'tests_fail']);
});

test('describeNote: who, where, what event and which line', () => {
  const cfg = loadConfig(tmpHome());
  const file = path.join('x', 'sounds', 'done', 'Горный Король - Ну всёёё.m4a');
  assert.deepEqual(describeNote('done', { source: 'claude', where: 'agent-voices' }, { file }, cfg), {
    title: 'Claude Code · agent-voices',
    body: 'Закончил — «Ну всёёё» (Горный Король)',
  });
  assert.deepEqual(describeNote('permission', { source: 'codex', where: 'api' }, { text: 'Нужно твоё разрешение.' }, cfg), {
    title: 'Codex · api',
    body: 'Просит разрешения — «Нужно твоё разрешение.»',
  });
  assert.deepEqual(describeNote('all_done', { source: 'orca' }, null, cfg), { title: 'Orca', body: 'Закончили все агенты (Orca)' });
  assert.deepEqual(describeNote('done', { source: 'claude' }, { file: path.join('s', 'ding.wav') }, cfg).body, 'Закончил — «ding»');
});

test('notifyCommand: toast on Windows, notification centre on macOS, notify-send on Linux; text stays an argument', () => {
  const note = { title: 'Claude Code · app', body: 'Закончил — «"; rm -rf ~»' };
  const [win, winArgs] = notifyCommand(note, { platform: 'win32' });
  assert.equal(win, 'powershell.exe');
  assert.ok(winArgs.some((a) => a.endsWith('notify.ps1')));
  assert.equal(Buffer.from(winArgs[winArgs.indexOf('-BodyB64') + 1], 'base64').toString('utf8'), note.body);
  assert.equal(winArgs[winArgs.indexOf('-AppId') + 1], 'AgentVoices');
  const [mac, macArgs] = notifyCommand(note, { platform: 'darwin' });
  assert.equal(mac, 'osascript');
  assert.deepEqual(macArgs.slice(-2), [note.title, note.body]);
  assert.ok(!macArgs.slice(0, -2).join(' ').includes('rm -rf'));
  assert.deepEqual(notifyCommand(note, { platform: 'linux' }), ['notify-send', ['--app-name=Agent Voices', note.title, note.body]]);
});

test('an event with its sound off still passes when it should notify, and not when notifications are off', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ events: { done: { enabled: false }, prompt: { enabled: false } } }));
  const ctx = (t) => ({ source: 'claude', sessionKey: 's', now: DAY + t });
  assert.equal(decide('done', ctx(0), loadConfig(home), home), 'done');
  assert.equal(decide('prompt', ctx(10_000), loadConfig(home), home), null);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ notifications: { enabled: false }, events: { done: { enabled: false } } }));
  assert.equal(decide('done', ctx(20_000), loadConfig(home), home), null);
});

test('settings: notifications switch and per-event notify are read and changed', () => {
  const home = tmpHome();
  let s = readSettings(home);
  assert.equal(s.notifications.enabled, true);
  assert.equal(s.events.find((e) => e.key === 'done').notify, true);
  assert.equal(s.events.find((e) => e.key === 'prompt').notify, false);
  s = updateSettings(home, { notifications: { enabled: false }, events: { prompt: { notify: true }, done: { notify: 'yes' } } });
  assert.equal(s.notifications.enabled, false);
  assert.equal(s.events.find((e) => e.key === 'prompt').notify, true);
  assert.equal(s.events.find((e) => e.key === 'done').notify, true);
});

test('projectName: last folder of a Windows or POSIX path', async () => {
  const { projectName } = await import('../core/notify.mjs');
  assert.equal(projectName('C:\\work\\api\\'), 'api');
  assert.equal(projectName('/home/me/agent-voices'), 'agent-voices');
  assert.equal(projectName('E:\\MyGames\\space-game'), 'space-game');
  assert.equal(projectName(''), undefined);
  assert.equal(projectName(undefined), undefined);
});
