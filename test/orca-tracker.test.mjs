import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrcaTracker } from '../core/orca-tracker.mjs';

const st = (paneKey, state, outcome) => ({ paneKey, state, ...(outcome ? { mainAgent: { state, outcome } } : {}) });

test('one agent: prompt, permission, back to work silently, done', () => {
  const t = createOrcaTracker();
  assert.equal(t.onStatus(st('a', 'working')), 'prompt');
  assert.equal(t.onStatus(st('a', 'working')), null);
  assert.equal(t.onStatus(st('a', 'blocked')), 'permission');
  assert.equal(t.onStatus(st('a', 'working')), null);
  assert.equal(t.onStatus(st('a', 'waiting')), 'question');
  assert.equal(t.onStatus(st('a', 'done', 'success')), 'done');
  assert.equal(t.onStatus(st('a', 'working')), 'prompt');
});

test('outcomes: failure, interruption, cancellation, superseded', () => {
  const t = createOrcaTracker();
  for (const [outcome, expected] of [['failure', 'error'], ['interruption', 'interrupt'], ['cancellation', 'interrupt'], ['superseded', null], ['unconfirmed', 'done']]) {
    t.onStatus(st('a', 'working'));
    assert.equal(t.onStatus(st('a', 'done', outcome)), expected, outcome);
  }
});

test('first sighting as done is not announced', () => {
  const t = createOrcaTracker();
  assert.equal(t.onStatus(st('x', 'done', 'success')), null);
});

test('all_done when the last of two or more working agents finishes', () => {
  const t = createOrcaTracker();
  t.onStatus(st('a', 'working'));
  t.onStatus(st('b', 'working'));
  assert.equal(t.onStatus(st('a', 'done', 'success')), 'done');
  assert.equal(t.onStatus(st('b', 'done', 'success')), 'all_done');
  t.onStatus(st('c', 'working'));
  assert.equal(t.onStatus(st('c', 'done', 'success')), 'done');
});

test('garbage payloads are ignored', () => {
  const t = createOrcaTracker();
  assert.equal(t.onStatus({}), null);
  assert.equal(t.onStatus(null), null);
});

test('a workspace removed while its agent worked no longer blocks all_done', () => {
  const t = createOrcaTracker();
  t.onStatus({ paneKey: 'a', state: 'working', workspaceId: 'w1' });
  t.onStatus({ paneKey: 'b', state: 'working', workspaceId: 'w2' });
  t.onStatus({ paneKey: 'c', state: 'working', workspaceId: 'w3' });
  t.forgetWorkspace('w3');
  assert.equal(t.onStatus({ paneKey: 'a', state: 'done', workspaceId: 'w1', mainAgent: { state: 'done', outcome: 'success' } }), 'done');
  assert.equal(t.onStatus({ paneKey: 'b', state: 'done', workspaceId: 'w2', mainAgent: { state: 'done', outcome: 'success' } }), 'all_done');
});

test('a pane silent for longer than the stale limit stops counting as busy', () => {
  const t = createOrcaTracker({ staleMs: 60_000 });
  t.onStatus({ paneKey: 'gone', state: 'working' }, 0);
  t.onStatus({ paneKey: 'a', state: 'working' }, 70_000);
  t.onStatus({ paneKey: 'b', state: 'working' }, 71_000);
  assert.equal(t.onStatus({ paneKey: 'a', state: 'done' }, 90_000), 'done');
  assert.equal(t.onStatus({ paneKey: 'b', state: 'done' }, 91_000), 'all_done');
});

test('done while other panes look busy: settleIfIdle turns it into all_done once Orca says nothing works', () => {
  const t = createOrcaTracker();
  t.onStatus({ paneKey: 'a', state: 'working' });
  t.onStatus({ paneKey: 'ghost', state: 'working' });
  assert.equal(t.onStatus({ paneKey: 'a', state: 'done' }), 'done');
  assert.equal(t.busyCount(), 1);
  assert.equal(t.settleIfIdle(), 'all_done');
  assert.equal(t.busyCount(), 0);
  assert.equal(t.settleIfIdle(), null);
});

test('an agent quiet for longer than the stale limit still gets its done', () => {
  const t = createOrcaTracker({ staleMs: 60_000 });
  t.onStatus({ paneKey: 'long', state: 'working' }, 0);
  assert.equal(t.onStatus({ paneKey: 'long', state: 'done' }, 7 * 3600 * 1000), 'done');
});
