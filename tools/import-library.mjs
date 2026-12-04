#!/usr/bin/env node
// Activates a pack and copies its voice lines from a local library folder.
//   node tools/import-library.mjs --pack <id> [libraryDir]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importPack, readPack } from '../core/packs.mjs';
import { homeDir } from '../core/state.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--pack');
if (at < 0 || !args[at + 1]) {
  console.log('usage: node tools/import-library.mjs --pack <id> [libraryDir]');
  process.exit(1);
}
const packId = args[at + 1];
const lib = args.filter((_, i) => i !== at && i !== at + 1)[0] || null;
const packsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'packs');
const { copied, missing } = importPack(lib, homeDir(), readPack(packsDir, packId));
console.log(`Пак ${packId} активен. Скопировано файлов: ${copied}`);
for (const [event, unit, phrase] of missing) console.log(`Не нашёл: ${event} <- ${unit}: «${phrase}»`);
