import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Windows PowerShell 5.1 reads a BOM-less script as ANSI: any non-ASCII byte can break its parsing.
test('PowerShell scripts are pure ASCII', () => {
  for (const f of ['install.ps1', 'core/play.ps1']) {
    const bad = [...fs.readFileSync(f)].findIndex((b) => b > 0x7f);
    assert.equal(bad, -1, `${f} has a non-ASCII byte at ${bad}`);
  }
});
