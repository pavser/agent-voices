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
