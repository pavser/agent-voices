// System notifications: who spoke (Claude Code, Codex, Orca), in which project, about what, and which
// line played. Windows: a toast for the "Agent Voices" app; macOS: Notification Centre; Linux: notify-send.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const NOTIFY_PS1 = path.join(path.dirname(fileURLToPath(import.meta.url)), 'notify.ps1');
export const APP_ID = 'AgentVoices';
const SOURCE_NAMES = { claude: 'Claude Code', codex: 'Codex', orca: 'Orca', cli: 'Agent Voices' };

// The last folder of a working directory, Windows or POSIX: "C:\work\api\" -> "api".
export function projectName(cwd) {
  if (typeof cwd !== 'string' || !cwd.trim()) return undefined;
  return cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || undefined;
}

// "Горный Король - Ну всёёё.m4a" -> «Ну всёёё» (Горный Король); "ding.wav" -> «ding»
function lineOf(item) {
  if (!item) return '';
  if (item.text) return `«${item.text}»`;
  const name = path.basename(item.file, path.extname(item.file));
  const at = name.indexOf(' - ');
  return at > 0 ? `«${name.slice(at + 3)}» (${name.slice(0, at)})` : `«${name}»`;
}

// ctx: { source, where? }; item: what played ({ file } | { text }) or null when the sound is off.
export function describeNote(event, ctx, item, cfg) {
  const who = SOURCE_NAMES[ctx.source] ?? String(ctx.source ?? 'Agent Voices');
  const title = ctx.where ? `${who} · ${ctx.where}` : who;
  const what = cfg.events[event]?.title ?? event;
  const line = lineOf(item);
  return { title, body: line ? `${what} — ${line}` : what };
}

export function notifyCommand(note, { platform = process.platform } = {}) {
  if (platform === 'win32') {
    const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
    return [
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', NOTIFY_PS1, '-TitleB64', b64(note.title), '-BodyB64', b64(note.body), '-AppId', APP_ID],
    ];
  }
  if (platform === 'darwin') {
    // Title and body are AppleScript arguments, never part of the script text.
    return ['osascript', ['-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', note.title, note.body]];
  }
  return ['notify-send', ['--app-name=Agent Voices', note.title, note.body]];
}

// Shows a notification; resolves when it is handed to the system. Never throws.
export function showNotification(note) {
  return new Promise((resolve) => {
    let child;
    try {
      const [cmd, args] = notifyCommand(note);
      child = spawn(cmd, args, { windowsHide: true, stdio: 'ignore' });
    } catch {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => child.kill(), 10000);
    child.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}
