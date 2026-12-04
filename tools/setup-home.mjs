#!/usr/bin/env node
// Prepares ~/.agent-voices: a folder per event with a README, and a short config.json (written once;
// later runs only fill in an empty ffplay path). Events stay out of it, so a pack's phrases apply
// until the user changes an event. Usage: node tools/setup-home.mjs [ffplayPath]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG } from '../core/catalog.mjs';
import { homeDir } from '../core/state.mjs';

export function setupHome(home, { ffplay = '' } = {}) {
  for (const [key, ev] of Object.entries(DEFAULT_CONFIG.events)) {
    const dir = path.join(home, 'sounds', key);
    fs.mkdirSync(dir, { recursive: true });
    const readme = [
      `Событие: ${key} — ${ev.title}`,
      '',
      'Положите сюда звуки (.wav .mp3 .m4a .ogg .flac .aiff). На каждое срабатывание играет случайный.',
      'Пока папка пустая, фразу скажет голос системы. Включать, выключать, менять громкость и фразы',
      'удобнее в настройках: панель Orca, /voices в Claude Code, «настрой голоса» в Codex.',
      '',
    ].join('\r\n');
    fs.writeFileSync(path.join(dir, 'README.txt'), `﻿${readme}`);
  }
  const file = path.join(home, 'config.json');
  let raw = null;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (raw === null) {
    const { volume, tts } = DEFAULT_CONFIG;
    const cfg = { volume, tts: { enabled: tts.enabled, voice: tts.voice, macVoice: tts.macVoice }, player: { ffplay } };
    fs.writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
    return cfg;
  }
  let cfg;
  try {
    cfg = JSON.parse(raw.replace(/^﻿/, ''));
  } catch (e) {
    // The user's file: never rewrite what we cannot read. The engine logs it and runs on defaults.
    console.warn(`config.json не разобрать (${e.message}), оставил как есть: ${file}`);
    return null;
  }
  if (cfg && typeof cfg === 'object' && !cfg.player?.ffplay && ffplay) {
    fs.copyFileSync(file, `${file}.bak`);
    cfg.player = { ...(cfg.player ?? {}), ffplay };
    fs.writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
  }
  return cfg;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const home = homeDir();
  setupHome(home, { ffplay: process.argv[2] ?? '' });
  console.log(`Готово: ${home}`);
}
