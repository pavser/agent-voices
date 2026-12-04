// What the settings screens (Orca panel, Claude pane, web page) read and change.
// Every change is validated and merged into the user's config.json, keeping keys it does not know.
import fs from 'node:fs';
import path from 'node:path';
import { EVENT_KEYS, PRIORITY_WAIT_MS } from './catalog.mjs';
import { importPack, listPacks, readPack, safeName } from './packs.mjs';
import { isAudioName, listSoundFiles, pickSound, play } from './player.mjs';
import { isPhraseList, loadConfig, readJsonFile } from './state.mjs';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export const packsDirOf = (home) => path.join(home, 'packs');

function assertEvent(event) {
  if (!EVENT_KEYS.includes(event)) throw new Error(`unknown event: ${event}`);
}

function readUserConfig(home) {
  const user = readJsonFile(home, 'config.json');
  return isPlainObject(user) ? user : {};
}

function writeUserConfig(home, cfg) {
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(home, 'config.json');
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

function eventEntry(cfg, key) {
  cfg.events = isPlainObject(cfg.events) ? cfg.events : {};
  cfg.events[key] = isPlainObject(cfg.events[key]) ? cfg.events[key] : {};
  return cfg.events[key];
}

export function readSettings(home, { packsDir = packsDirOf(home) } = {}) {
  const cfg = loadConfig(home);
  const active = readJsonFile(home, 'pack.json');
  return {
    home,
    enabled: cfg.enabled,
    volume: cfg.volume,
    tts: { enabled: cfg.tts.enabled !== false, voice: cfg.tts.voice, macVoice: cfg.tts.macVoice },
    notifications: { enabled: cfg.notifications.enabled },
    pack: isPlainObject(active) && active.id ? { id: active.id, title: active.title ?? active.id } : null,
    packs: listPacks(packsDir),
    events: EVENT_KEYS.map((key) => {
      const e = cfg.events[key];
      const muted = new Set(e.muted);
      return {
        key,
        title: e.title,
        enabled: e.enabled,
        notify: e.notify,
        volume: e.volume,
        priority: e.priority,
        phrases: e.phrases,
        files: listSoundFiles(home, key).map((name) => ({ name, muted: muted.has(name) })),
      };
    }),
  };
}

// patch: { enabled?, volume?, notifications?: { enabled? }, tts?: { enabled?, voice?, macVoice? },
//         events?: { [key]: { enabled?, notify?, volume?, phrases? } } }
export function updateSettings(home, patch = {}, opts = {}) {
  const cfg = readUserConfig(home);
  if (typeof patch.enabled === 'boolean') cfg.enabled = patch.enabled;
  if (inRange(patch.volume, 0, 1)) cfg.volume = patch.volume;
  if (isPlainObject(patch.notifications) && typeof patch.notifications.enabled === 'boolean') {
    cfg.notifications = { ...(isPlainObject(cfg.notifications) ? cfg.notifications : {}), enabled: patch.notifications.enabled };
  }
  if (isPlainObject(patch.tts)) {
    const tts = isPlainObject(cfg.tts) ? cfg.tts : {};
    if (typeof patch.tts.enabled === 'boolean') tts.enabled = patch.tts.enabled;
    for (const k of ['voice', 'macVoice']) if (typeof patch.tts[k] === 'string') tts[k] = patch.tts[k];
    if (Object.keys(tts).length) cfg.tts = tts;
  }
  if (isPlainObject(patch.events)) {
    for (const [key, p] of Object.entries(patch.events)) {
      if (!EVENT_KEYS.includes(key) || !isPlainObject(p)) continue;
      const change = {};
      if (typeof p.enabled === 'boolean') change.enabled = p.enabled;
      if (typeof p.notify === 'boolean') change.notify = p.notify;
      if (inRange(p.volume, 0, 1)) change.volume = p.volume;
      if (isPhraseList(p.phrases)) change.phrases = p.phrases.map((s) => s.trim());
      if (Object.keys(change).length) Object.assign(eventEntry(cfg, key), change);
    }
  }
  writeUserConfig(home, cfg);
  return readSettings(home, opts);
}

export function setFileMuted(home, event, name, muted, opts = {}) {
  assertEvent(event);
  const cfg = readUserConfig(home);
  const entry = eventEntry(cfg, event);
  const list = new Set(Array.isArray(entry.muted) ? entry.muted.filter((n) => typeof n === 'string') : []);
  if (muted) list.add(String(name));
  else list.delete(String(name));
  entry.muted = [...list];
  writeUserConfig(home, cfg);
  return readSettings(home, opts);
}

function cleanFileName(name) {
  return safeName(path.basename(String(name).replace(/\\/g, '/')));
}

// Saves an uploaded sound into the event's folder; returns the name it got.
export function addSound(home, event, name, base64) {
  assertEvent(event);
  const clean = cleanFileName(name);
  if (!clean || !isAudioName(clean)) throw new Error(`not an audio file: ${name}`);
  const data = Buffer.from(String(base64), 'base64');
  if (data.length === 0 || data.length > MAX_UPLOAD_BYTES) throw new Error('file is empty or larger than 20 MB');
  const dir = path.join(home, 'sounds', event);
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(clean);
  let finalName = clean;
  for (let i = 2; fs.existsSync(path.join(dir, finalName)); i++) finalName = `${path.basename(clean, ext)} (${i})${ext}`;
  fs.writeFileSync(path.join(dir, finalName), data);
  return finalName;
}

// Moves a sound to ~/.agent-voices/trash/<event>/, never deletes it.
export function removeSound(home, event, name) {
  assertEvent(event);
  const clean = cleanFileName(name);
  const file = path.join(home, 'sounds', event, clean);
  if (!clean || clean !== String(name) || !fs.existsSync(file)) throw new Error(`sound not found: ${name}`);
  const trash = path.join(home, 'trash', event);
  fs.mkdirSync(trash, { recursive: true });
  let dest = path.join(trash, clean);
  if (fs.existsSync(dest)) dest = path.join(trash, `${Date.now()} ${clean}`);
  fs.renameSync(file, dest);
}

// Plays one file of an event, or what the event would play now. Ignores cooldowns.
export async function preview(home, event, name) {
  assertEvent(event);
  const cfg = loadConfig(home);
  let item;
  if (name) {
    const clean = cleanFileName(name);
    const file = path.join(home, 'sounds', event, clean);
    if (clean !== String(name) || !fs.existsSync(file)) throw new Error(`sound not found: ${name}`);
    item = { file };
  } else item = pickSound(home, event, cfg);
  if (!item) return false;
  const ev = cfg.events[event];
  return play(item, cfg, PRIORITY_WAIT_MS.normal, home, cfg.volume * ev.volume);
}

export function applyPack(home, id, library = null, { packsDir = packsDirOf(home) } = {}) {
  return importPack(library, home, readPack(packsDir, id));
}
