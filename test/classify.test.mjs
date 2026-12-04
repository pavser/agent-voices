import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, classifyCommand, commandOf, exitOk } from '../core/classify.mjs';

const c = (hook_event_name, extra = {}) => classify({ hook_event_name, ...extra });
const bash = (hook, command, extra = {}) => c(hook, { tool_name: 'Bash', tool_input: { command }, ...extra });

test('session start / end', () => {
  assert.equal(c('SessionStart', { source: 'startup' }), 'ready');
  assert.equal(c('SessionStart', { source: 'clear' }), 'ready');
  assert.equal(c('SessionStart', { source: 'resume' }), 'resume');
  assert.equal(c('SessionStart', { source: 'fork' }), 'resume');
  assert.equal(c('SessionStart', { source: 'compact' }), null);
  assert.equal(c('SessionEnd', { reason: 'clear' }), null);
  assert.equal(c('SessionEnd', { reason: 'resume' }), null);
  assert.equal(c('SessionEnd', { reason: 'other' }), 'goodbye');
  assert.equal(c('SessionEnd', { reason: 'prompt_input_exit' }), 'goodbye');
});

test('turn lifecycle', () => {
  assert.equal(c('UserPromptSubmit', { prompt: 'hi' }), 'prompt');
  assert.equal(c('Stop'), 'done');
  assert.equal(c('Interrupt'), 'interrupt');
  assert.equal(c('PreCompact', { trigger: 'auto' }), 'compact');
  assert.equal(c('PostModelSwitch'), 'model_switch');
  assert.equal(c('TeammateIdle'), 'idle');
  assert.equal(c('SubagentStart', { agent_type: 'Explore' }), 'subagent_start');
  assert.equal(c('SubagentStop'), 'subagent_done');
  assert.equal(c('Elicitation'), 'question');
});

test('stop failures', () => {
  for (const e of ['rate_limit', 'billing_error', 'account_on_hold']) assert.equal(c('StopFailure', { error: e }), 'limit');
  for (const e of ['authentication_failed', 'oauth_org_not_allowed', 'cloud_credential_error']) assert.equal(c('StopFailure', { error: e }), 'auth');
  for (const e of ['server_error', 'unknown', 'max_output_tokens', 'model_not_found']) assert.equal(c('StopFailure', { error: e }), 'error');
  assert.equal(c('StopFailure'), 'error');
});

test('notifications and permissions', () => {
  const n = (t) => c('Notification', { notification_type: t });
  assert.equal(n('permission_prompt'), 'permission');
  assert.equal(n('idle_prompt'), 'idle');
  assert.equal(n('elicitation_dialog'), 'question');
  assert.equal(n('elicitation_url_dialog'), 'question');
  assert.equal(n('agent_needs_input'), 'question');
  assert.equal(n('quota_auto_resume_fired'), 'limit_reset');
  assert.equal(n('quota_auto_resume_disabled'), 'limit');
  assert.equal(n('auth_success'), null);
  assert.equal(c('PermissionRequest', { tool_name: 'Bash' }), 'permission');
});

test('pre tool use', () => {
  assert.equal(c('PreToolUse', { tool_name: 'AskUserQuestion' }), 'question');
  assert.equal(c('PreToolUse', { tool_name: 'ExitPlanMode' }), 'plan');
  assert.equal(c('PreToolUse', { tool_name: 'WebSearch' }), 'web');
  assert.equal(c('PreToolUse', { tool_name: 'WebFetch' }), 'web');
  assert.equal(c('PreToolUse', { tool_name: 'web_search' }), 'web');
  assert.equal(bash('PreToolUse', 'rm -rf build'), 'danger');
  assert.equal(bash('PreToolUse', 'git push --force origin main'), 'danger');
  assert.equal(bash('PreToolUse', 'git reset --hard HEAD~1'), 'danger');
  assert.equal(bash('PreToolUse', 'Remove-Item -Recurse -Force .\\dist'), 'danger');
  assert.equal(bash('PreToolUse', 'ls -la'), null);
  assert.equal(bash('PreToolUse', 'git commit -m x'), null);
});

test('post tool use: git and tests', () => {
  assert.equal(bash('PostToolUse', 'git commit -m "x"'), 'commit');
  assert.equal(bash('PostToolUse', 'git add . && git commit -m x && git push'), 'push');
  assert.equal(bash('PostToolUse', 'git push origin feat'), 'push');
  assert.equal(bash('PostToolUse', 'npm test', { tool_response: { stdout: 'ok', exit_code: 0 } }), 'tests_pass');
  assert.equal(bash('PostToolUse', 'npm test', { tool_response: { stdout: 'fail', exit_code: 1 } }), 'tests_fail');
  assert.equal(bash('PostToolUse', 'pytest -q', { tool_response: 'Exit code: 2\nFAILED' }), 'tests_fail');
  assert.equal(bash('PostToolUse', 'git commit -m x', { tool_response: { exitCode: 1 } }), null);
  assert.equal(bash('PostToolUse', 'ls'), null);
  assert.equal(c('PostToolUse', { tool_name: 'EnterWorktree' }), 'workspace_new');
});

test('post tool use failure', () => {
  assert.equal(bash('PostToolUseFailure', 'pytest'), 'tests_fail');
  assert.equal(bash('PostToolUseFailure', 'cat nope'), 'tool_fail');
  assert.equal(c('PostToolUseFailure', { tool_name: 'Read' }), null);
  assert.equal(c('PostToolUseFailure', { tool_name: 'ToolSearch' }), null);
  assert.equal(c('PostToolUseFailure', { tool_name: 'Bash', is_interrupt: true, tool_input: { command: 'x' } }), null);
});

test('codex shell tool with array command', () => {
  const p = { hook_event_name: 'PostToolUse', tool_name: 'shell', tool_input: { command: ['bash', '-lc', 'cargo test'] }, tool_response: { exit_code: 0 } };
  assert.equal(classify(p), 'tests_pass');
  assert.equal(classify({ hook_event_name: 'PreToolUse', tool_name: 'exec_command', tool_input: { cmd: 'git clean -fdx' } }), 'danger');
});

test('garbage in, null out', () => {
  assert.equal(classify({}), null);
  assert.equal(classify(null), null);
  assert.equal(classify('nope'), null);
  assert.equal(c('SomethingNew'), null);
});

test('helpers', () => {
  assert.equal(commandOf({ command: ['a', 'b'] }), 'a b');
  assert.equal(commandOf({ cmd: 'x' }), 'x');
  assert.equal(commandOf(null), '');
  assert.equal(exitOk(undefined), true);
  assert.equal(exitOk({ exit_code: 3 }), false);
  assert.equal(exitOk({ metadata: { exit_code: 0 } }), true);
  assert.equal(exitOk('Exit code: 0'), true);
  assert.equal(exitOk({ interrupted: true }), false);
  assert.equal(classifyCommand('dotnet test').post(true), 'tests_pass');
  assert.equal(classifyCommand('rm -rf /tmp/x').pre, 'danger');
});

test('tests detection: piped runs judged by output, words in quotes and installs are not test runs', () => {
  const post = (command, tool_response) => classify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response });
  assert.equal(post('npm test 2>&1 | tail -30', { stdout: 'Tests: 2 failed, 10 passed', exit_code: 0 }), 'tests_fail');
  assert.equal(post('npm test 2>&1 | tail -30', { stdout: 'Tests: 12 passed', exit_code: 0 }), 'tests_pass');
  assert.equal(post('pytest -q | head -5', { stdout: 'collected 3 items', exit_code: 0 }), null);
  assert.equal(post('git commit -m "fix flaky pytest fixture"', { exit_code: 0 }), 'commit');
  assert.equal(post('npm i -D jest', { exit_code: 0 }), null);
  assert.equal(post('cat jest.config.js', { exit_code: 0 }), null);
  assert.equal(post('git commit -m "add vitest"', { exit_code: 1 }), null);
  assert.equal(post('cd app && CI=1 npx vitest run', { exit_code: 0 }), 'tests_pass');
  assert.equal(post('npm test && git push', { exit_code: 0 }), 'push');
  assert.equal(classify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git commit -m "remove rm -rf from docs"' } }), null);
});
