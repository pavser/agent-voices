import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EVENT_KEYS } from '../core/catalog.mjs';
import { setupHome } from '../tools/setup-home.mjs';

test('setupHome: folders with a README for every event, config written once, user edits kept', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wc3home-'));
  setupHome(home, { ffplay: 'C:/ff/ffplay.exe' });
  for (const key of EVENT_KEYS) assert.ok(fs.existsSync(path.join(home, 'sounds', key, 'README.txt')), key);
  const cfg = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  assert.equal(cfg.player.ffplay, 'C:/ff/ffplay.exe');
  assert.equal(cfg.events, undefined, 'events stay out so pack phrases apply');
  assert.equal(cfg.volume, 0.8);

  cfg.volume = 0.2;
  cfg.player.ffplay = '';
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(cfg));
  setupHome(home, { ffplay: 'C:/ff/ffplay.exe' });
  const again = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  assert.equal(again.volume, 0.2);
  assert.equal(again.player.ffplay, 'C:/ff/ffplay.exe');
});

test('setupHome: a config.json it cannot parse is left byte for byte', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'avhome-'));
  const broken = '{ "volume": 0.3, }';
  fs.writeFileSync(path.join(home, 'config.json'), broken);
  setupHome(home, { ffplay: 'C:/ff/ffplay.exe' });
  assert.equal(fs.readFileSync(path.join(home, 'config.json'), 'utf8'), broken);
});
