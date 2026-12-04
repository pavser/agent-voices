import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CONFIG, EVENT_KEYS } from '../core/catalog.mjs';
import { loadConfig, claim } from '../core/state.mjs';
import { decide } from '../core/dispatch.mjs';

// These tests check behaviour, not defaults: every event is switched on in their homes.
const ALL_ON = { events: Object.fromEntries(EVENT_KEYS.map((k) => [k, { enabled: true }])) };
const tmpHome = () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentvoices-'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(ALL_ON));
  return home;
};
const DAY = new Date(2026, 11, 5, 14, 0, 0).getTime();
const S = 1000;

test('catalog has all 31 event keys with phrases and groups', () => {
  const expected = ['ready', 'resume', 'prompt', 'done', 'done_long', 'all_done', 'goodbye', 'permission', 'question', 'plan', 'idle', 'interrupt', 'limit', 'limit_reset', 'compact', 'auth', 'error', 'tool_fail', 'commit', 'push', 'tests_pass', 'tests_fail', 'danger', 'workspace_new', 'workspace_gone', 'subagent_start', 'subagent_done', 'web', 'model_switch', 'annoyed', 'night'];
  assert.deepEqual([...EVENT_KEYS].sort(), [...expected].sort());
  for (const k of expected) {
    const e = DEFAULT_CONFIG.events[k];
    assert.ok(e.phrases.length > 0, k);
    assert.ok(['high', 'normal', 'low'].includes(e.priority), k);
    assert.ok(typeof e.group === 'string', k);
  }
  for (const k of expected) assert.equal(DEFAULT_CONFIG.events[k].volume, 1, k);
  assert.equal(DEFAULT_CONFIG.events.done.phrases[0], 'Готово.');
  assert.equal(DEFAULT_CONFIG.events.limit.phrases[0], 'Лимит исчерпан.');
  assert.equal(DEFAULT_CONFIG.tts.voice, 'Microsoft Irina Desktop');
  assert.equal(DEFAULT_CONFIG.tts.macVoice, 'Milena');
});

test('loadConfig: missing or broken config gives defaults, user values merge', () => {
  const home = tmpHome();
  assert.equal(loadConfig(home).events.done.phrases[0], 'Готово.');
  fs.writeFileSync(path.join(home, 'config.json'), '{ broken');
  assert.equal(loadConfig(home).volume, DEFAULT_CONFIG.volume);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ volume: 0.3, events: { done: { phrases: ['Сделано'] } } }));
  const cfg = loadConfig(home);
  assert.equal(cfg.volume, 0.3);
  assert.deepEqual(cfg.events.done.phrases, ['Сделано']);
  assert.equal(cfg.events.done.group, 'finish');
  assert.equal(cfg.events.limit.phrases[0], 'Лимит исчерпан.');
});

test('loadConfig: the active pack phrases sit between defaults and the user config', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'pack.json'), JSON.stringify({ id: 'p', title: 'P', phrases: { done: ['Дело сделано!'], limit: ['Нужно больше золота!'] } }));
  assert.equal(loadConfig(home).events.done.phrases[0], 'Дело сделано!');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ events: { done: { phrases: ['Моё'] } } }));
  const cfg = loadConfig(home);
  assert.deepEqual(cfg.events.done.phrases, ['Моё']);
  assert.equal(cfg.events.limit.phrases[0], 'Нужно больше золота!');
  assert.equal(cfg.events.prompt.phrases[0], 'Принято.');
});

test('loadConfig: nonsense values in config fall back per field', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ volume: 'loud', events: { done: { phrases: [], priority: 'urgent', volume: 7, group: 5 } } }));
  const cfg = loadConfig(home);
  assert.equal(cfg.volume, DEFAULT_CONFIG.volume);
  assert.deepEqual(cfg.events.done.phrases, ['Готово.']);
  assert.equal(cfg.events.done.priority, 'normal');
  assert.equal(cfg.events.done.volume, 1);
  assert.equal(cfg.events.done.group, 'finish');
});

test('claim: second claim inside the window loses, after the window wins', () => {
  const home = tmpHome();
  assert.equal(claim(home, 'group-finish', 4000, DAY), true);
  assert.equal(claim(home, 'group-finish', 4000, DAY + 100), false);
  assert.equal(claim(home, 'group-finish', 4000, DAY + 4001), true);
  assert.equal(claim(home, 'group-other', 4000, DAY + 4002), true);
});

test('decide: disabled event and global switch', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ events: { done: { enabled: false, notify: false } } }));
  assert.equal(decide('done', { source: 'claude', sessionKey: 's', now: DAY }, loadConfig(home), home), null);
  assert.equal(decide('nonexistent', { source: 'claude', sessionKey: 's', now: DAY }, loadConfig(home), home), null);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ enabled: false }));
  assert.equal(decide('prompt', { source: 'claude', sessionKey: 's', now: DAY }, loadConfig(home), home), null);
});

test('decide: group dedupe across sources', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  assert.equal(decide('done', { source: 'claude', sessionKey: 'a', now: DAY }, cfg, home), 'done');
  assert.equal(decide('done', { source: 'orca', sessionKey: 'pane', now: DAY + 800 }, cfg, home), null);
  assert.equal(decide('permission', { source: 'orca', sessionKey: 'pane', now: DAY + 900 }, cfg, home), 'permission');
});

test('decide: per-event cooldown for noisy events', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  assert.equal(decide('web', { source: 'claude', sessionKey: 's', now: DAY }, cfg, home), 'web');
  assert.equal(decide('web', { source: 'claude', sessionKey: 's', now: DAY + 10 * S }, cfg, home), null);
  assert.equal(decide('web', { source: 'claude', sessionKey: 's', now: DAY + 61 * S }, cfg, home), 'web');
});

test('decide: 5 prompts within 2 minutes become annoyed', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  const got = [0, 20, 40, 60, 80].map((t) => decide('prompt', { source: 'claude', sessionKey: 's', now: DAY + t * S }, cfg, home));
  assert.deepEqual(got, ['prompt', 'prompt', 'prompt', 'prompt', 'annoyed']);
  assert.equal(decide('prompt', { source: 'claude', sessionKey: 's', now: DAY + 100 * S }, cfg, home), 'prompt');
});

test('decide: first prompt after midnight is night, once per night', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  const night = new Date(2026, 11, 6, 1, 30).getTime();
  assert.equal(decide('prompt', { source: 'claude', sessionKey: 's', now: night }, cfg, home), 'night');
  assert.equal(decide('prompt', { source: 'claude', sessionKey: 's', now: night + 600 * S }, cfg, home), 'prompt');
  const nextNight = new Date(2026, 11, 7, 0, 10).getTime();
  assert.equal(decide('prompt', { source: 'claude', sessionKey: 's', now: nextNight }, cfg, home), 'night');
});

test('decide: long work turns done into done_long, per session', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  decide('prompt', { source: 'claude', sessionKey: 'long', now: DAY }, cfg, home);
  decide('prompt', { source: 'codex', sessionKey: 'short', now: DAY + 5 * S }, cfg, home);
  assert.equal(decide('done', { source: 'codex', sessionKey: 'short', now: DAY + 20 * S }, cfg, home), 'done');
  assert.equal(decide('done', { source: 'claude', sessionKey: 'long', now: DAY + 301 * S }, cfg, home), 'done_long');
  assert.equal(decide('done', { source: 'claude', sessionKey: 'long', now: DAY + 400 * S }, cfg, home), 'done');
});

test('claim race: many processes on a stale claim, exactly one wins', async () => {
  const { spawn } = await import('node:child_process');
  const fixture = new URL('./fixtures/claim-once.mjs', import.meta.url);
  for (let round = 0; round < 3; round++) {
    const home = tmpHome();
    fs.mkdirSync(path.join(home, 'state'), { recursive: true });
    fs.writeFileSync(path.join(home, 'state', 'group-attention.claim'), String(Date.now() - 60000));
    const startAt = Date.now() + 700;
    const runs = Array.from({ length: 8 }, () => new Promise((resolve) => {
      let out = '';
      const p = spawn(process.execPath, [fixture.pathname.replace(/^\/([A-Za-z]:)/, '$1'), home, 'group-attention', String(startAt)]);
      p.stdout.on('data', (d) => (out += d));
      p.on('exit', () => resolve(out));
    }));
    const results = await Promise.all(runs);
    assert.equal(results.filter((r) => r === '1').length, 1, `round ${round}: ${results.join(',')}`);
  }
});

test('all_done plays after a hook already said done', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  assert.equal(decide('done', { source: 'claude', sessionKey: 'b', now: DAY }, cfg, home), 'done');
  assert.equal(decide('all_done', { source: 'orca', sessionKey: 'pane', now: DAY + 800 }, cfg, home), 'all_done');
});

test('the same prompt reported twice (hook + Orca) counts once toward annoyed', () => {
  const home = tmpHome();
  const cfg = loadConfig(home);
  const at = (t, source) => decide('prompt', { source, sessionKey: source, now: DAY + t * S }, cfg, home);
  const got = [at(0, 'claude'), at(0.8, 'orca'), at(20, 'claude'), at(20.8, 'orca'), at(40, 'claude'), at(60, 'claude')];
  assert.ok(!got.includes('annoyed'), got.join(','));
  assert.equal(at(80, 'claude'), 'annoyed');
});

test('state.json: concurrent updates from many processes are all kept', async () => {
  const { spawn } = await import('node:child_process');
  const { readState } = await import('../core/state.mjs');
  const fixture = new URL('./fixtures/state-add.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const home = tmpHome();
  const startAt = Date.now() + 700;
  const ids = Array.from({ length: 8 }, (_, i) => `p${i}`);
  await Promise.all(ids.map((id) => new Promise((resolve) => spawn(process.execPath, [fixture, home, id, String(startAt)]).on('exit', resolve))));
  assert.deepEqual(Object.keys(readState(home).keys ?? {}).sort(), ids);
});

test('state.json: sessions older than a day are dropped on the next prompt', async () => {
  const { readState, writeState } = await import('../core/state.mjs');
  const home = tmpHome();
  const cfg = loadConfig(home);
  writeState(home, { sessions: { old: DAY - 25 * 3600 * S, recent: DAY - 3600 * S } });
  decide('prompt', { source: 'claude', sessionKey: 'now', now: DAY }, cfg, home);
  assert.deepEqual(Object.keys(readState(home).sessions).sort(), ['now', 'recent']);
});

test('night window that crosses midnight: once per night, evening and after-midnight are the same night', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ ...ALL_ON, night: { fromHour: 22, toHour: 5 } }));
  const cfg = loadConfig(home);
  const at = (d, h, m) => decide('prompt', { source: 'claude', sessionKey: 's', now: new Date(2026, 11, d, h, m).getTime() }, cfg, home);
  assert.equal(at(5, 21, 0), 'prompt');
  assert.equal(at(5, 23, 0), 'night');
  assert.equal(at(6, 1, 0), 'prompt');
  assert.equal(at(6, 22, 30), 'night');
});
