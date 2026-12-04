// Sound packs: a pack.json with phrases (for the system voice) and a map that picks voice lines
// out of a local library folder (<Group>/.../<Speaker>/<line> <Speaker>, <Group>. <Source>.m4a).
// Packs never ship audio; the user points at files they have.
import fs from 'node:fs';
import path from 'node:path';
import { AUDIO_EXTENSIONS } from './catalog.mjs';

const GROUP_SUFFIX = /,\s*(орда|альянс|нежить|ночные эльфы)/i;

export function normalize(s) {
  return String(s)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function phraseOf(file, speaker) {
  let base = path.basename(file, path.extname(file));
  const at = base.toLowerCase().lastIndexOf(speaker.toLowerCase());
  if (at > 0) base = base.slice(0, at);
  else {
    const m = base.match(GROUP_SUFFIX);
    if (m) base = base.slice(0, m.index).replace(/\s*\S+$/, '');
  }
  return base.replace(/[[\]]/g, '').replace(/[\s.,]+$/, '').trim();
}

// Every audio file in a folder without subfolders; the folder's name is the speaker.
export function scanLibrary(lib) {
  const lines = [];
  (function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const hasSubdirs = entries.some((e) => e.isDirectory());
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (!hasSubdirs && AUDIO_EXTENSIONS.includes(path.extname(e.name).toLowerCase())) {
        const unit = path.basename(dir);
        const phrase = phraseOf(p, unit);
        if (phrase) lines.push({ unit, phrase, file: p });
      }
    }
  })(lib);
  return lines;
}

export const safeName = (s) => String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/^[\s.]+|[\s.]+$/g, '');

// map: { event: [[speaker, phrase fragment], ...] }. Copies matches, never overwrites or deletes.
export function importSounds(lib, home, map) {
  const lines = scanLibrary(lib);
  const missing = [];
  let copied = 0;
  for (const [event, rules] of Object.entries(map)) {
    const dir = path.join(home, 'sounds', event);
    fs.mkdirSync(dir, { recursive: true });
    for (const [unit, phrase] of rules) {
      const hits = lines.filter((l) => normalize(l.unit) === normalize(unit) && normalize(l.phrase).includes(normalize(phrase)));
      if (hits.length === 0) missing.push([event, unit, phrase]);
      for (const hit of hits) {
        const dest = path.join(dir, `${safeName(`${hit.unit} - ${hit.phrase}`)}${path.extname(hit.file).toLowerCase()}`);
        if (fs.existsSync(dest)) continue;
        fs.copyFileSync(hit.file, dest);
        copied++;
      }
    }
  }
  return { copied, missing };
}

// Makes a pack the active one (its phrases) and, given a library, copies its voice lines in.
export function importPack(lib, home, pack) {
  fs.mkdirSync(home, { recursive: true });
  const report = lib ? importSounds(lib, home, pack.map ?? {}) : { copied: 0, missing: [] };
  const { id, title, description, phrases } = pack;
  fs.writeFileSync(path.join(home, 'pack.json'), `${JSON.stringify({ id, title, description, phrases }, null, 2)}\n`);
  return report;
}

export function readPack(packsDir, id) {
  return JSON.parse(fs.readFileSync(path.join(packsDir, safeName(id), 'pack.json'), 'utf8'));
}

export function listPacks(packsDir) {
  let dirs = [];
  try {
    dirs = fs.readdirSync(packsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return [];
  }
  const packs = [];
  for (const d of dirs) {
    try {
      const p = readPack(packsDir, d.name);
      packs.push({ id: p.id ?? d.name, title: p.title ?? d.name, description: p.description ?? '' });
    } catch {}
  }
  return packs;
}
