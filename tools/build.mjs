#!/usr/bin/env node
// Writes the hook files of the Claude Code and Codex plugins and copies core/ into all three plugins,
// so each installed plugin is self-contained. Run before installing: node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const claudeHook = { type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/core/voices.mjs', 'claude'], async: true, timeout: 30 };
const CLAUDE_EVENTS = {
  SessionStart: null,
  SessionEnd: null,
  UserPromptSubmit: null,
  Stop: null,
  StopFailure: null,
  Notification: 'permission_prompt|idle_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input|quota_auto_resume_fired|quota_auto_resume_disabled',
  PermissionRequest: null,
  PreToolUse: 'Bash|PowerShell|AskUserQuestion|ExitPlanMode|WebSearch|WebFetch',
  PostToolUse: 'Bash|PowerShell|EnterWorktree',
  PostToolUseFailure: null,
  SubagentStart: null,
  SubagentStop: null,
  PreCompact: null,
  TeammateIdle: null,
  PostModelSwitch: null,
  Elicitation: null,
};

const codexHook = {
  type: 'command',
  command: 'node "${PLUGIN_ROOT}/core/voices.mjs" codex',
  commandWindows: 'node "${PLUGIN_ROOT}\\core\\voices.mjs" codex',
  async: true,
  timeout: 30,
};
const CODEX_EVENTS = ['SessionStart', 'SessionEnd', 'UserPromptSubmit', 'Stop', 'Interrupt', 'PermissionRequest', 'PreToolUse', 'PostToolUse', 'PreCompact', 'SubagentStart', 'SubagentStop'];
// Codex caps these at 3 s (SessionEnd also always runs synchronously); the core hands their sound to a
// background process, so the hook itself is done in well under a second.
const CODEX_LIMITS = {
  SessionEnd: { timeout: 3, async: undefined },
  Interrupt: { timeout: 3 },
};
const codexHandler = (event) => JSON.parse(JSON.stringify({ ...codexHook, ...(CODEX_LIMITS[event] ?? {}) }));

function hooksFile(entries, extra = {}) {
  const hooks = {};
  for (const [event, matcher, handler] of entries) hooks[event] = [{ ...(matcher ? { matcher } : {}), hooks: [handler] }];
  return `${JSON.stringify({ description: 'Agent Voices: звуки и голоса на события агента', ...extra, hooks }, null, 2)}\n`;
}

function write(rel, content) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

write('plugins/claude/hooks/hooks.json', hooksFile(Object.entries(CLAUDE_EVENTS).map(([e, m]) => [e, m, claudeHook]), { modules: ['./register.tsx'] }));
write('plugins/codex/hooks/hooks.json', hooksFile(CODEX_EVENTS.map((e) => [e, null, codexHandler(e)])));
for (const plugin of ['claude', 'codex', 'orca']) {
  const target = path.join(root, 'plugins', plugin, 'core');
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'core'), target, { recursive: true });
}
for (const plugin of ['claude', 'codex']) {
  const target = path.join(root, 'plugins', plugin, 'skills');
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'skills'), target, { recursive: true });
}
console.log('built: plugins/claude, plugins/codex, plugins/orca');
