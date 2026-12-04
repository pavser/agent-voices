import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalize, scanLibrary, importSounds, importPack } from '../core/packs.mjs';

function fakeLibrary() {
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'wc3lib-'));
  const put = (rel) => {
    const p = path.join(lib, ...rel.split('/'));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, 'x');
  };
  put('Орда/Орда/Раб - Батрак/Чо надо хозяин Раб - Батрак, Орда. Warcraft 3.m4a');
  put('Орда/Орда/Раб - Батрак/Хо-ро-шо Раб - Батрак, Орда. Warcraft 3.m4a');
  put('Альянс/Альянс/Работник/[Опять работа] Работник, Альянс.Warcraft 3.m4a');
  put('Альянс/Альянс/Горный Король/Ну всёёё Горный Король, Альянс. Warcraft 3.m4a');
  put('Альянс/Альянс/Работник, Альянс. Warcraft 3.mp3');
  return lib;
}

test('normalize: case, ё, punctuation and spaces', () => {
  assert.equal(normalize('  Хо-ро-шо!  '), 'хорошо');
  assert.equal(normalize('Ну всёёё'), 'ну всеее');
  assert.equal(normalize('[Опять  работа]'), 'опять работа');
});

test('scanLibrary: unit lines only, phrase without the unit suffix', () => {
  const lines = scanLibrary(fakeLibrary());
  assert.equal(lines.length, 4);
  const peon = lines.find((l) => l.unit === 'Раб - Батрак' && l.phrase === 'Чо надо хозяин');
  assert.ok(peon);
  assert.ok(lines.find((l) => l.unit === 'Работник' && l.phrase === 'Опять работа'));
});

test('importSounds: copies matches into event folders, keeps user files, reports misses', () => {
  const lib = fakeLibrary();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wc3home-'));
  fs.mkdirSync(path.join(home, 'sounds', 'done'), { recursive: true });
  fs.writeFileSync(path.join(home, 'sounds', 'done', 'mine.wav'), 'x');
  const map = {
    permission: [['Раб - Батрак', 'Чо надо хозяин']],
    prompt: [['Работник', 'Опять работа'], ['Раб - Батрак', 'хорошо']],
    done: [['Горный Король', 'Ну все']],
    limit: [['Мясник', 'Заплатил налоги']],
  };
  const report = importSounds(lib, home, map);
  const ls = (e) => fs.readdirSync(path.join(home, 'sounds', e)).sort();
  assert.deepEqual(ls('permission'), ['Раб - Батрак - Чо надо хозяин.m4a']);
  assert.deepEqual(ls('prompt'), ['Раб - Батрак - Хо-ро-шо.m4a', 'Работник - Опять работа.m4a']);
  assert.deepEqual(ls('done'), ['mine.wav', 'Горный Король - Ну всёёё.m4a'].sort());
  assert.deepEqual(report.missing, [['limit', 'Мясник', 'Заплатил налоги']]);
  assert.equal(report.copied, 4);
  assert.equal(importSounds(lib, home, map).copied, 0);
});

test('importPack: copies the pack map and makes it the active pack (phrases, no map)', () => {
  const lib = fakeLibrary();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'avhome-'));
  const pack = { id: 'wc3', title: 'WC3', description: 'd', phrases: { done: ['Дело сделано!'] }, map: { done: [['Горный Король', 'Ну все']] } };
  const report = importPack(lib, home, pack);
  assert.equal(report.copied, 1);
  const active = JSON.parse(fs.readFileSync(path.join(home, 'pack.json'), 'utf8'));
  assert.deepEqual(active, { id: 'wc3', title: 'WC3', description: 'd', phrases: { done: ['Дело сделано!'] } });
});

test('importPack without a library only switches phrases', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'avhome-'));
  const report = importPack(null, home, { id: 'x', title: 'X', phrases: { done: ['Ок'] }, map: { done: [['A', 'b']] } });
  assert.deepEqual(report, { copied: 0, missing: [] });
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, 'pack.json'), 'utf8')).id, 'x');
});
