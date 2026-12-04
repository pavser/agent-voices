// Turns a hook payload (Claude Code or Codex, both send the same Claude-style JSON on stdin)
// into one of the catalog's event keys, or null when the payload is not worth a sound.

const SHELL_TOOLS = /^(bash|powershell|shell|local_shell|shell_command|exec_command|unified_exec|run_shell_command)$/i;
const SCOUT_TOOLS = /^(websearch|webfetch|web_search|web_fetch)$/i;
const QUESTION_TOOLS = /^(askuserquestion|request_user_input)$/i;

const GOLD_ERRORS = new Set(['rate_limit', 'billing_error', 'account_on_hold']);
const AUTH_ERRORS = new Set(['authentication_failed', 'oauth_org_not_allowed', 'cloud_credential_error']);

const NOTIFICATIONS = {
  permission_prompt: 'permission',
  idle_prompt: 'idle',
  elicitation_dialog: 'question',
  elicitation_url_dialog: 'question',
  agent_needs_input: 'question',
  quota_auto_resume_fired: 'limit_reset',
  quota_auto_resume_disabled: 'limit',
};

// One shell segment (between ; & |) at a time, so flags of one command never leak into another.
const DANGER = [
  (s) => /^\s*(?:sudo\s+)?rm\s/.test(s) && rmIsRecursiveForce(s),
  (s) => /\bRemove-Item\b/i.test(s) && /\s-Recurse\b/i.test(s) && /\s-Force\b/i.test(s),
  (s) => /\bgit\s+reset\s+.*--hard\b|\bgit\s+reset\s+--hard\b/.test(s),
  (s) => /\bgit\s+push\b/.test(s) && /\s(--force|--force-with-lease|-f)(\s|=|$)/.test(s),
  (s) => /\bgit\s+clean\s+(-\w*f|.*\s-\w*f)/.test(s),
  (s) => /\bgit\s+branch\s+.*-D\b/.test(s),
  (s) => /\bgit\s+stash\s+(drop|clear)\b/.test(s),
  (s) => /\bgit\s+checkout\s+--\s+\.(\s|$)/.test(s),
  (s) => /\bdrop\s+(table|database|schema)\b/i.test(s),
  (s) => /\bmkfs(\.\w+)?\b/.test(s),
  (s) => /\bdd\s+.*\bof=\/dev\//.test(s),
  (s) => /\bformat\s+[a-z]:/i.test(s),
  (s) => /\b(del|erase)\s+.*\/s\b/i.test(s) || /\b(rd|rmdir)\s+.*\/s\b/i.test(s),
];

// A test runner only counts at the head of a command (after env assignments and runner wrappers).
const TEST_HEAD = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|(?:jest|vitest|mocha|ava|pytest|phpunit|rspec|ctest)\b|playwright\s+test\b|python\d?(?:\.\d+)?\s+-m\s+(?:pytest|unittest)\b|go\s+test\b|cargo\s+(?:test|nextest)\b|dotnet\s+test\b|(?:\.\/)?mvnw?\b.*\btest\b|(?:\.\/)?gradlew?(?:\.bat)?\b.*\btest\b|node\s+--test\b|deno\s+test\b|mix\s+test\b|Invoke-Pester\b)/i;
const GIT_HEAD = /^git\b(?:\s+-[cC]\s+\S+)*\s+(commit|push)\b/;
const WRAPPERS = /^(?:(?:\w+=\S*|sudo|time|npx|bunx|(?:pnpm|yarn)\s+(?:dlx|exec)|uv\s+run|poetry\s+run|pipenv\s+run|bundle\s+exec)\s+)+/;
const FAIL_MARK = /\b[1-9]\d*\s+(?:failed|failing|failures?|errors?)\b|^FAIL\b|^not ok\b|\bFAILED\b/m;
const PASS_MARK = /\b[1-9]\d*\s+(?:passed|passing)\b|^ok\b|\bAll tests passed\b|test result: ok\b|^OK\b/m;

function rmIsRecursiveForce(segment) {
  const flags = segment.split(/\s+/).filter((t) => t.startsWith('-'));
  const letters = flags.filter((f) => !f.startsWith('--')).join('');
  const recursive = /[rR]/.test(letters) || flags.includes('--recursive');
  const force = /f/.test(letters) || flags.includes('--force');
  return recursive && force;
}

// Quoted text (commit messages, echo) never decides anything.
const stripQuotes = (s) => s.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""');

// Chains (&& || ; newline &) of pipelines (|), redirections like 2>&1 removed first.
function chains(cmd) {
  return stripQuotes(cmd)
    .replace(/\d*>&\d+|&>>?/g, ' ')
    .split(/&&|\|\||;|\n|&/)
    .map((chain) => chain.split('|').map((s) => s.trim()).filter(Boolean))
    .filter((p) => p.length > 0);
}

const head = (segment) => segment.replace(WRAPPERS, '').trim();

export const isShellTool = (name) => SHELL_TOOLS.test(String(name ?? ''));

const SHELL_WRAPPER = /^(?:\S*[\\/])?(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?$/i;
const SCRIPT_FLAG = /^(?:-l?c|-Command|-c)$/i;

// The command line a tool ran, with a shell wrapper (bash -lc "...", powershell -Command ...) peeled off.
export function commandOf(toolInput) {
  if (!toolInput || typeof toolInput !== 'object') return typeof toolInput === 'string' ? toolInput : '';
  const raw = toolInput.command ?? toolInput.cmd ?? toolInput.script ?? '';
  if (Array.isArray(raw)) {
    const parts = raw.map(String);
    const flag = parts.findIndex((p, i) => i > 0 && SCRIPT_FLAG.test(p));
    if (SHELL_WRAPPER.test(parts[0] ?? '') && flag > 0 && flag < parts.length - 1) return parts.slice(flag + 1).join(' ');
    return parts.join(' ');
  }
  if (typeof raw !== 'string') return '';
  const wrapped = raw.match(/^\s*(?:bash|sh|zsh)\s+-l?c\s+(['"])([\s\S]*)\1\s*$/);
  return wrapped ? wrapped[2] : raw;
}

export function outputOf(resp) {
  if (typeof resp === 'string') return resp;
  if (!resp || typeof resp !== 'object') return '';
  return [resp.stdout, resp.stderr, resp.output, resp.aggregated_output].filter((s) => typeof s === 'string').join('\n');
}

export function exitOk(resp) {
  if (resp == null) return true;
  if (typeof resp === 'string') {
    const m = resp.match(/exit(?:\s|_)?code:?\s*(-?\d+)/i);
    return m ? Number(m[1]) === 0 : true;
  }
  if (typeof resp !== 'object') return true;
  if (resp.interrupted === true || resp.is_error === true || resp.isError === true) return false;
  const code = resp.exit_code ?? resp.exitCode ?? resp.returnCode ?? resp.metadata?.exit_code ?? resp.metadata?.exitCode;
  if (typeof code === 'number') return code === 0;
  if (typeof resp.output === 'string') return exitOk(resp.output);
  return true;
}

// pre: the event before the command runs (danger). post(ok, output): the event after it ran.
export function classifyCommand(cmd) {
  const all = chains(typeof cmd === 'string' ? cmd : '');
  const segs = all.flat();
  const pre = segs.some((s) => DANGER.some((d) => d(s))) ? 'danger' : null;
  let tests = null;
  for (const pipeline of all) {
    const at = pipeline.findIndex((s) => TEST_HEAD.test(head(s)));
    if (at >= 0) tests = { piped: at < pipeline.length - 1 };
  }
  const gitVerbs = new Set(segs.map((s) => head(s).match(GIT_HEAD)?.[1]).filter(Boolean));
  return {
    pre,
    post(ok, output = '') {
      if (tests) {
        // A pipe (| tail) hides the runner's exit code: trust what it printed instead.
        if (tests.piped) {
          if (FAIL_MARK.test(output)) return 'tests_fail';
          if (!ok) return 'tests_fail';
          if (!PASS_MARK.test(output)) return null;
        } else if (!ok) return 'tests_fail';
      }
      if (!ok) return null;
      if (gitVerbs.has('push')) return 'push';
      if (gitVerbs.has('commit')) return 'commit';
      return tests ? 'tests_pass' : null;
    },
  };
}

const norm = (s) => String(s ?? '').replace(/[_\s-]/g, '').toLowerCase();

export function classify(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const tool = String(payload.tool_name ?? '');
  const isShell = SHELL_TOOLS.test(tool);
  const cmd = () => commandOf(payload.tool_input);

  switch (norm(payload.hook_event_name)) {
    case 'sessionstart': {
      const src = payload.source;
      if (src === 'resume' || src === 'fork') return 'resume';
      if (src === 'compact') return null;
      return 'ready';
    }
    case 'sessionend':
      return payload.reason === 'clear' || payload.reason === 'resume' ? null : 'goodbye';
    case 'userpromptsubmit':
      return 'prompt';
    case 'stop':
      return 'done';
    case 'stopfailure':
      if (GOLD_ERRORS.has(payload.error)) return 'limit';
      if (AUTH_ERRORS.has(payload.error)) return 'auth';
      return 'error';
    case 'interrupt':
      return 'interrupt';
    case 'notification':
      return NOTIFICATIONS[payload.notification_type] ?? null;
    case 'permissionrequest':
      return 'permission';
    case 'elicitation':
      return 'question';
    case 'pretooluse':
      if (QUESTION_TOOLS.test(tool)) return 'question';
      if (/^exitplanmode$/i.test(tool)) return 'plan';
      if (SCOUT_TOOLS.test(tool)) return 'web';
      if (isShell) return classifyCommand(cmd()).pre;
      return null;
    case 'posttooluse':
      if (/^enterworktree$/i.test(tool)) return 'workspace_new';
      if (isShell) return classifyCommand(cmd()).post(exitOk(payload.tool_response), outputOf(payload.tool_response));
      return null;
    case 'posttoolusefailure':
      if (payload.is_interrupt === true || !isShell) return null;
      return classifyCommand(cmd()).post(false, outputOf(payload.tool_response ?? payload.error)) === 'tests_fail' ? 'tests_fail' : 'tool_fail';
    case 'subagentstart':
      return 'subagent_start';
    case 'subagentstop':
      return 'subagent_done';
    case 'precompact':
      return 'compact';
    case 'postmodelswitch':
      return 'model_switch';
    case 'teammateidle':
      return 'idle';
    default:
      return null;
  }
}
