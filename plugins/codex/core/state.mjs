// Files under the agent-voices home: config.json (the user's), state/ (ours), voices.log.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CONFIG } from './catalog.mjs';

export function homeDir() {
  return process.env.AGENT_VOICES_HOME || path.join(os.homedir(), '.agent-voices');
}

function stateDir(home) {
  const dir = path.join(home, 'state');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function log(home, message) {
  try {
    fs.mkdirSync(home, { recursive: true });
    const file = path.join(home, 'voices.log');
    try {
      if (fs.statSync(file).size > 512 * 1024) fs.renameSync(file, `${file}.1`);
    } catch {}
    fs.appendFileSync(file, `${new Date().toISOString()} ${message}\n`);
  } catch {}
}

export function merge(base, over) {
  if (Array.isArray(over)) return over.slice();
  if (over && typeof over === 'object' && base && typeof base === 'object' && !Array.isArray(base)) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
    return out;
  }
  return over === undefined ? base : over;
}

// undefined when the file is missing, null when it is not valid JSON (logged).
export function readJsonFile(home, name) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(home, name), 'utf8');
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(raw.replace(/^﻿/, ''));
  } catch (e) {
    log(home, `${name} is not valid JSON, ignoring it: ${e.message}`);
    return null;
  }
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export const isPhraseList = (v) => Array.isArray(v) && v.length > 0 && v.every((p) => typeof p === 'string' && p.trim());

// Keeps every value the engine relies on usable: a field the user broke falls back to the layer beneath.
function sanitize(cfg, base) {
  if (typeof cfg.enabled !== 'boolean') cfg.enabled = base.enabled;
  if (!inRange(cfg.volume, 0, 1)) cfg.volume = base.volume;
  cfg.tts = isPlainObject(cfg.tts) ? cfg.tts : { ...base.tts };
  if (!inRange(cfg.tts.volume, 0, 100)) cfg.tts.volume = base.tts.volume;
  if (!inRange(cfg.tts.rate, -10, 10)) cfg.tts.rate = base.tts.rate;
  for (const k of ['voice', 'macVoice']) if (typeof cfg.tts[k] !== 'string') cfg.tts[k] = base.tts[k];
  cfg.notifications = isPlainObject(cfg.notifications) ? cfg.notifications : { ...base.notifications };
  if (typeof cfg.notifications.enabled !== 'boolean') cfg.notifications.enabled = base.notifications.enabled;
  cfg.player = isPlainObject(cfg.player) ? cfg.player : { ...base.player };
  if (typeof cfg.player.ffplay !== 'string') cfg.player.ffplay = '';
  for (const k of ['groupWindowSec', 'doneLongSec']) if (!inRange(cfg[k], 0, 86400)) cfg[k] = base[k];
  const events = {};
  for (const [key, b] of Object.entries(base.events)) {
    const e = isPlainObject(cfg.events?.[key]) ? cfg.events[key] : { ...b };
    if (typeof e.enabled !== 'boolean') e.enabled = b.enabled;
    if (typeof e.notify !== 'boolean') e.notify = b.notify;
    if (!inRange(e.volume, 0, 1)) e.volume = b.volume;
    if (!['high', 'normal', 'low'].includes(e.priority)) e.priority = b.priority;
    if (typeof e.group !== 'string' || !e.group) e.group = b.group;
    if (!inRange(e.cooldownSec, 0, 86400)) e.cooldownSec = b.cooldownSec;
    if (!isPhraseList(e.phrases)) e.phrases = b.phrases.slice();
    e.muted = Array.isArray(e.muted) ? e.muted.filter((n) => typeof n === 'string') : [];
    e.title = b.title;
    events[key] = e;
  }
  cfg.events = events;
  return cfg;
}

// Defaults, then the active pack's phrases (pack.json), then the user's config.json.
export function loadConfig(home) {
  const base = structuredClone(DEFAULT_CONFIG);
  const pack = readJsonFile(home, 'pack.json');
  if (isPlainObject(pack?.phrases)) {
    for (const [key, phrases] of Object.entries(pack.phrases)) if (base.events[key] && isPhraseList(phrases)) base.events[key].phrases = phrases.slice();
  }
  const user = readJsonFile(home, 'config.json');
  const merged = isPlainObject(user) ? merge(structuredClone(base), user) : structuredClone(base);
  return sanitize(merged, base);
}

export function readState(home) {
  try {
    return JSON.parse(fs.readFileSync(path.join(stateDir(home), 'state.json'), 'utf8'));
  } catch {
    return {};
  }
}

export function writeState(home, state) {
  const file = path.join(stateDir(home), 'state.json');
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.rmSync(tmp, { force: true });
  }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const LOCK_STALE_MS = 2000;

// Runs fn while holding a short cross-process lock file. Locks are released at once; one older than
// 2 s belongs to a crashed process and is taken over. After 2 s of waiting fn runs anyway, so a sound
// is never held up for long.
export function withLock(file, fn) {
  const mine = `${process.pid}.${Math.random().toString(36).slice(2)}`;
  const deadline = Date.now() + LOCK_STALE_MS;
  let locked = false;
  while (!locked && Date.now() < deadline) {
    try {
      locked = createExclusive(file, mine);
    } catch {
      break;
    }
    if (!locked) {
      const taken = readStamp(file);
      if (taken !== null && Date.now() - taken > LOCK_STALE_MS) fs.rmSync(file, { force: true });
      else pause(3);
    }
  }
  try {
    return fn();
  } finally {
    if (locked) {
      try {
        if (fs.readFileSync(file, 'utf8') === mine) fs.rmSync(file, { force: true });
      } catch {}
    }
  }
}

// Read, change and write state.json as one step across processes. fn mutates the state or returns a new one.
export function updateState(home, fn) {
  return withLock(path.join(stateDir(home), 'state.lock'), () => {
    const state = readState(home);
    const next = fn(state) ?? state;
    writeState(home, next);
    return next;
  });
}

// Creates `file` holding `content` only if it does not exist, and never as a half-written file:
// the content goes to a private temp file first, then a hard link publishes it atomically.
export function createExclusive(file, content) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, content);
  try {
    fs.linkSync(tmp, file);
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// The number a claim or lock file holds; its modification time when the content is unreadable; null when gone.
export function readStamp(file) {
  try {
    const n = Number(fs.readFileSync(file, 'utf8'));
    return Number.isFinite(n) && n > 0 ? n : fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

// "First one wins" across processes: the claim file holds the time it was taken, and checking and
// taking it happen under one lock, so exactly one caller wins a free or stale claim.
export function claim(home, key, windowMs, now = Date.now()) {
  const file = path.join(stateDir(home), `${key}.claim`);
  return withLock(`${file}.lock`, () => {
    const taken = readStamp(file);
    if (taken !== null && now - taken < windowMs) return false;
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, String(now));
    fs.renameSync(tmp, file);
    return true;
  });
}
