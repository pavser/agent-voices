#!/usr/bin/env node
// Entry point.
//   node voices.mjs claude|codex       hook mode: reads the hook JSON from stdin, prints nothing, exits 0
//   node voices.mjs play <event>       play one event now, skipping cooldowns
//   node voices.mjs demo               play every event once
//   node voices.mjs list               events, volumes and sounds
//   node voices.mjs ui [--no-open]     the settings page (background server on 127.0.0.1)
//   node voices.mjs rpc <method> [b64] one settings call as JSON (used by the Claude Code pane)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENT_KEYS } from './catalog.mjs';
import { classify } from './classify.mjs';
import { dispatch } from './dispatch.mjs';
import { projectName } from './notify.mjs';
import { handleRpc } from './rpc.mjs';
import { startServer } from './server.mjs';
import { readSettings } from './settings.mjs';
import { homeDir, log, readJsonFile } from './state.mjs';

function readStdin(timeoutMs = 1500) {
  if (process.stdin.isTTY) return Promise.resolve('');
  return new Promise((resolve) => {
    let data = '';
    const done = () => {
      clearTimeout(timer);
      resolve(data);
    };
    const timer = setTimeout(done, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', done);
    process.stdin.on('error', done);
  });
}

async function hook(source) {
  let payload = {};
  try {
    payload = JSON.parse((await readStdin()).replace(/^﻿/, '') || '{}');
  } catch (e) {
    log(homeDir(), `${source}: bad hook JSON: ${e.message}`);
  }
  const event = classify(payload);
  if (!event) return;
  const sessionKey = `${source}:${payload?.session_id ?? payload?.sessionId ?? 'default'}`;
  const detail = payload.tool_name ?? payload.notification_type ?? payload.error ?? payload.source ?? payload.reason ?? '';
  const ctx = { source, sessionKey, detail, where: projectName(payload.cwd) };
  // Codex gives SessionEnd and Interrupt hooks 1-3 s and runs SessionEnd in the foreground: those
  // hand the work to a background process and return at once. Every other hook (Stop, permission,
  // tools) has time and waits for its sound, so it plays even if Codex ends the hook's process tree.
  if (source === 'codex' && SHORT_CODEX_HOOKS.has(String(payload.hook_event_name).toLowerCase())) return inBackground(event, ctx);
  await dispatch(event, ctx);
}

const SHORT_CODEX_HOOKS = new Set(['sessionend', 'interrupt']);

function inBackground(event, ctx) {
  const job = Buffer.from(JSON.stringify({ event, ctx }), 'utf8').toString('base64');
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'dispatch', job], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });
  child.on('error', (e) => log(homeDir(), `background dispatch failed to start: ${e.message}`));
  child.unref();
}

// `dispatch <base64 {event, ctx}>`: what a Codex hook handed over, run here to the end.
async function backgroundDispatch(job) {
  const { event, ctx } = JSON.parse(Buffer.from(job, 'base64').toString('utf8'));
  await dispatch(event, ctx);
}

function list() {
  const s = readSettings(homeDir());
  console.log(`Дом: ${s.home}${s.pack ? `   пак: ${s.pack.title}` : ''}   громкость: ${Math.round(s.volume * 100)}%`);
  for (const e of s.events) {
    const on = e.files.filter((f) => !f.muted).length;
    const what = e.files.length > 0 ? `${on}/${e.files.length} файл(ов)` : `голос: «${e.phrases[0]}»`;
    console.log(`${e.enabled ? 'вкл ' : 'выкл'}  ${String(Math.round(e.volume * 100)).padStart(3)}%  ${e.key.padEnd(15)} ${e.title.padEnd(46)} ${what}`);
  }
}

function openInBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd.exe', ['/d', '/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { windowsHide: true, stdio: 'ignore', detached: true }).unref();
}

async function reachable(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok;
  } catch {
    return false;
  }
}

// `ui`: start (or reuse) the settings page in the background, print its address, open a browser.
// `ui --no-open`: the same without the browser (for an agent that opens it itself).
// `ui --serve`: run the server in this process (what the background copy does).
async function ui(args) {
  const home = homeDir();
  const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 47821;
  if (args.includes('--serve')) {
    const IDLE_MS = 30 * 60 * 1000;
    let idle;
    const srv = await startServer(home, {
      port,
      onActivity: () => {
        clearTimeout(idle);
        idle = setTimeout(() => srv.close().then(() => process.exit(0)), IDLE_MS);
      },
    });
    fs.mkdirSync(path.join(home, 'state'), { recursive: true });
    fs.writeFileSync(path.join(home, 'state', 'ui.json'), JSON.stringify({ url: srv.url, pid: process.pid }));
    idle = setTimeout(() => srv.close().then(() => process.exit(0)), IDLE_MS);
    process.stdout.write(`${srv.url}\n`);
    return 'keep-alive';
  }
  let url = readJsonFile(home, path.join('state', 'ui.json'))?.url;
  if (!url || !(await reachable(url))) {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'ui', '--serve', '--port', String(port)], {
      windowsHide: true,
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    url = await new Promise((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (d) => {
        out += d;
        if (out.includes('\n')) resolve(out.trim());
      });
      child.on('exit', () => reject(new Error('settings server did not start, see voices.log')));
    });
    child.stdout.destroy();
    child.unref();
  }
  console.log(url);
  if (!args.includes('--no-open')) openInBrowser(url);
}

// `rpc <method> [base64 JSON params]`: one settings call, answered as JSON on stdout.
async function rpc(method, arg) {
  try {
    const raw = !arg ? '{}' : arg.trim().startsWith('{') ? arg : Buffer.from(arg, 'base64').toString('utf8');
    const params = JSON.parse(raw);
    console.log(JSON.stringify({ ok: true, result: await handleRpc(homeDir(), method, params) }));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: e.message }));
  }
}

const USAGE = `usage: node voices.mjs <command>
  list                                 events, volumes, sounds
  play <event>                         hear an event now
  demo                                 hear every event
  ui [--no-open]                       settings page (prints its address)
  set volume <0-100>                   master volume
  set on|off                           all sounds on or off
  set notify on|off                    system notifications on or off
  set <event> on|off                   one event's sound on or off
  set <event> notify on|off            one event's notification on or off
  set <event> volume <0-100>           one event's volume
  set <event> phrase <text>            what the system voice says when the event has no files
  pack <id> [library folder]           switch pack (and copy its lines from a library)
  rpc <method> [json]                  one settings call, JSON out
  claude|codex                         hook mode (reads hook JSON on stdin)`;

// Quote-free settings changes for people and agents in any shell.
async function set(what, rest) {
  const home = homeDir();
  const percent = (v) => {
    const n = Number(String(v).replace('%', ''));
    if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(`volume must be 0-100, got ${v}`);
    return n / 100;
  };
  const onOff = (v) => (v === 'on' ? true : v === 'off' ? false : undefined);
  let patch;
  if (what === 'volume') patch = { volume: percent(rest[0]) };
  else if (what === 'on' || what === 'off') patch = { enabled: what === 'on' };
  else if (what === 'notify' && onOff(rest[0]) !== undefined) patch = { notifications: { enabled: onOff(rest[0]) } };
  else if (EVENT_KEYS.includes(what)) {
    const [field, ...value] = rest;
    if (onOff(field) !== undefined) patch = { events: { [what]: { enabled: onOff(field) } } };
    else if (field === 'notify' && onOff(value[0]) !== undefined) patch = { events: { [what]: { notify: onOff(value[0]) } } };
    else if (field === 'volume') patch = { events: { [what]: { volume: percent(value[0]) } } };
    else if (field === 'phrase' && value.length) patch = { events: { [what]: { phrases: [value.join(' ')] } } };
  }
  if (!patch) {
    console.log(USAGE);
    return;
  }
  const s = await handleRpc(home, 'update', { patch });
  const ev = s.events.find((e) => e.key === what);
  console.log(
    ev
      ? `${ev.key}: звук ${ev.enabled ? 'вкл' : 'выкл'}, уведомление ${ev.notify ? 'вкл' : 'выкл'}, громкость ${Math.round(ev.volume * 100)}%, фраза «${ev.phrases[0]}»`
      : `Звуки ${s.enabled ? 'вкл' : 'выкл'}, уведомления ${s.notifications.enabled ? 'вкл' : 'выкл'}, громкость ${Math.round(s.volume * 100)}%`,
  );
}

async function main() {
  const [mode, arg, ...rest] = process.argv.slice(2);
  if (mode === 'claude' || mode === 'codex') return hook(mode);
  if (mode === 'dispatch') return backgroundDispatch(arg);
  if (mode === 'play') {
    const played = await dispatch(arg, { source: 'cli', force: true });
    console.log(played ? `played ${played}` : `unknown event: ${arg}. Try: ${EVENT_KEYS.join(', ')}`);
    return;
  }
  if (mode === 'demo') {
    for (const key of EVENT_KEYS) {
      console.log(key);
      await dispatch(key, { source: 'cli', force: true });
    }
    return;
  }
  if (mode === 'list') return list();
  if (mode === 'ui') return ui([arg, ...rest].filter(Boolean));
  if (mode === 'rpc') return rpc(arg, rest[0]);
  if (mode === 'set') return set(arg, rest).catch((e) => console.log(`Ошибка: ${e.message}`));
  if (mode === 'pack') {
    const r = await handleRpc(homeDir(), 'pack', { id: arg, library: rest[0] });
    console.log(`Пак ${r.settings.pack?.title ?? arg} включён. Скопировано файлов: ${r.copied}${r.missing.length ? `, не нашёл реплик: ${r.missing.length}` : ''}`);
    return;
  }
  console.log(USAGE);
}

main()
  .catch((e) => log(homeDir(), `fatal ${e?.stack ?? e}`))
  .then((r) => {
    if (r !== 'keep-alive') process.exit(0);
  });
