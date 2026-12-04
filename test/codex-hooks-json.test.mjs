import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Codex caps SessionEnd and Interrupt hooks at 3 s and runs SessionEnd synchronously; a larger timeout
// or async there only earns a warning in Codex.
test('Codex hooks.json respects Codex limits', () => {
  const { hooks } = JSON.parse(fs.readFileSync('plugins/codex/hooks/hooks.json', 'utf8'));
  for (const name of ['SessionEnd', 'Interrupt']) {
    const h = hooks[name][0].hooks[0];
    assert.ok(h.timeout <= 3, `${name} timeout ${h.timeout}`);
  }
  assert.equal(hooks.SessionEnd[0].hooks[0].async, undefined);
  assert.equal(hooks.Stop[0].hooks[0].async, true);
});
