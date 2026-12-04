// Chooses what to play for an event and plays it, one voice at a time across all agents.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AUDIO_EXTENSIONS } from './catalog.mjs';
import { log, readState, writeState } from './state.mjs';

const PLAY_PS1 = path.join(path.dirname(fileURLToPath(import.meta.url)), 'play.ps1');
const LOCK_TTL_MS = 20000;
const PLAY_TIMEOUT_MS = 20000;

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const isAudioName = (name) => AUDIO_EXTENSIONS.includes(path.extname(name).toLowerCase());

export function listSoundFiles(home, event) {
  try {
    return fs
      .readdirSync(path.join(home, 'sounds', event), { withFileTypes: true })
      .filter((d) => d.isFile() && isAudioName(d.name))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

export function pickSound(home, event, cfg) {
  const dir = path.join(home, 'sounds', event);
  const muted = new Set(cfg.events[event]?.muted ?? []);
  const files = listSoundFiles(home, event)
    .filter((n) => !muted.has(n))
    .map((n) => path.join(dir, n));
  if (files.length > 0) {
    const state = readState(home);
    const last = state.lastFile?.[event];
    const choices = files.length > 1 ? files.filter((f) => f !== last) : files;
    const file = pick(choices);
    state.lastFile = { ...(state.lastFile ?? {}), [event]: file };
    writeState(home, state);
    return { file };
  }
  const phrases = cfg.events[event]?.phrases ?? [];
  if (cfg.tts?.enabled !== false && phrases.length > 0) return { text: pick(phrases) };
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The lock file holds the time it expires, so a crashed player never blocks the others for long.
export async function acquireVoice(home, waitMs) {
  const dir = path.join(home, 'state');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'voice.lock');
  const deadline = Date.now() + waitMs;
  for (;;) {
    const expires = String(Date.now() + LOCK_TTL_MS);
    try {
      fs.writeFileSync(file, expires, { flag: 'wx' });
      return () => {
        try {
          if (fs.readFileSync(file, 'utf8') === expires) fs.rmSync(file, { force: true });
        } catch {}
      };
    } catch (e) {
      if (e.code !== 'EEXIST') return () => {};
    }
    let held = NaN;
    try {
      held = Number(fs.readFileSync(file, 'utf8'));
    } catch {}
    if (Number.isFinite(held) && Date.now() > held) {
      try {
        const stale = `${file}.${process.pid}.${Date.now()}.old`;
        fs.renameSync(file, stale);
        fs.rmSync(stale, { force: true });
      } catch {}
      continue;
    }
    if (Date.now() >= deadline) return null;
    await sleep(120);
  }
}

let ffplayCache;
export function findFfplay(cfg, platform = process.platform) {
  if (cfg.player?.ffplay) return fs.existsSync(cfg.player.ffplay) ? cfg.player.ffplay : null;
  if (ffplayCache !== undefined) return ffplayCache;
  ffplayCache = null;
  // Hooks may run with a short PATH; Homebrew's folders are not always on it.
  const extra = platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : platform === 'linux' ? ['/usr/bin', '/usr/local/bin'] : [];
  for (const dir of [...(process.env.PATH ?? '').split(path.delimiter), ...extra]) {
    const candidate = path.join(dir.replace(/^"|"$/g, ''), platform === 'win32' ? 'ffplay.exe' : 'ffplay');
    if (dir && fs.existsSync(candidate)) {
      ffplayCache = candidate;
      break;
    }
  }
  return ffplayCache;
}

function powershell(args) {
  return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', PLAY_PS1, ...args]];
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 0.8));

// [command, args] for one sound. volume: master x event, 0..1.
export function commandFor(item, cfg, { platform = process.platform, ffplay = findFfplay(cfg, platform), volume = cfg.volume } = {}) {
  const vol = clamp01(volume);
  const tts = cfg.tts ?? {};
  if (item.file) {
    if (ffplay) return [ffplay, ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-volume', String(Math.round(vol * 100)), item.file]];
    if (platform === 'win32') return powershell(['-File', item.file, '-Volume', String(vol)]);
    if (platform === 'darwin') return ['afplay', ['-v', String(vol), item.file]];
    return ['paplay', [item.file]];
  }
  const ttsVol = vol * (Number(tts.volume ?? 100) / 100);
  if (platform === 'win32') {
    return powershell([
      '-TextB64', Buffer.from(item.text, 'utf8').toString('base64'),
      '-Voice', String(tts.voice ?? ''),
      '-Rate', String(tts.rate ?? 0),
      '-Volume', String(ttsVol),
    ]);
  }
  if (platform === 'darwin') {
    // The chosen voice may not be downloaded: fall back to the system voice. Text and voice stay arguments.
    const script = 'say -v "$1" "[[volm $3]] $2" 2>/dev/null || say "[[volm $3]] $2"';
    return ['/bin/sh', ['-c', script, 'say', String(tts.macVoice || 'Milena'), item.text, ttsVol.toFixed(2)]];
  }
  return ['spd-say', ['-w', item.text]];
}

function run([cmd, args]) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: 'ignore' });
    } catch {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => child.kill(), PLAY_TIMEOUT_MS);
    child.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

export async function play(item, cfg, waitMs, home, volume = cfg.volume) {
  const release = await acquireVoice(home, waitMs);
  if (!release) {
    log(home, `busy, dropped ${item.file ?? item.text}`);
    return false;
  }
  try {
    return await run(commandFor(item, cfg, { volume }));
  } finally {
    release();
  }
}
