// From "this happened" to "say this": substitutions, cooldowns, de-duplication, playback.
import { PRIORITY_WAIT_MS } from './catalog.mjs';
import { pickSound, play } from './player.mjs';
import { claim, homeDir, loadConfig, log, readState, writeState } from './state.mjs';

const ENDS_WORK = new Set(['done', 'limit', 'auth', 'error', 'interrupt']);

const localDay = (now) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const enabled = (cfg, key) => cfg.events[key] && cfg.events[key].enabled !== false;

function substitute(event, ctx, cfg, home) {
  const { now, sessionKey = 'default' } = ctx;
  if (event === 'prompt') {
    const state = readState(home);
    state.sessions = { ...(state.sessions ?? {}), [sessionKey]: now };
    const windowMs = (cfg.annoyed?.windowSec ?? 120) * 1000;
    let prompts = (state.prompts ?? []).filter((t) => now - t < windowMs);
    // The same prompt can arrive twice (a Claude hook and Orca's status); count it once.
    const sameAsLast = prompts.length > 0 && now - prompts[prompts.length - 1] < (cfg.groupWindowSec ?? 4) * 1000;
    if (sameAsLast) {
      state.prompts = prompts;
      writeState(home, state);
      return 'prompt';
    }
    prompts.push(now);
    let result = 'prompt';
    if (prompts.length >= (cfg.annoyed?.prompts ?? 5) && enabled(cfg, 'annoyed')) {
      result = 'annoyed';
      prompts = [];
    } else {
      const hour = new Date(now).getHours();
      const { fromHour = 0, toHour = 5 } = cfg.night ?? {};
      if (hour >= fromHour && hour < toHour && state.lastNight !== localDay(now) && enabled(cfg, 'night')) {
        result = 'night';
        state.lastNight = localDay(now);
      }
    }
    state.prompts = prompts;
    writeState(home, state);
    return result;
  }
  if (ENDS_WORK.has(event)) {
    const state = readState(home);
    const started = state.sessions?.[sessionKey];
    if (started === undefined) return event;
    delete state.sessions[sessionKey];
    writeState(home, state);
    const long = now - started >= (cfg.doneLongSec ?? 300) * 1000;
    if (event === 'done' && long && enabled(cfg, 'done_long')) return 'done_long';
  }
  return event;
}

export function decide(event, ctx, cfg, home) {
  if (!cfg.enabled || !cfg.events[event]) return null;
  const final = substitute(event, ctx, cfg, home);
  const ev = cfg.events[final];
  if (!ev || ev.enabled === false) return null;
  if (ev.cooldownSec > 0 && !claim(home, `event-${final}`, ev.cooldownSec * 1000, ctx.now)) return null;
  if (!claim(home, `group-${ev.group}`, (cfg.groupWindowSec ?? 4) * 1000, ctx.now)) return null;
  return final;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ctx: { source, sessionKey, delayMs?, force?, home? }. Never throws; returns what it played.
export async function dispatch(event, ctx = {}) {
  const home = ctx.home ?? homeDir();
  try {
    const cfg = loadConfig(home);
    if (ctx.delayMs) await sleep(ctx.delayMs);
    const final = ctx.force
      ? (cfg.events[event] ? event : null)
      : decide(event, { ...ctx, now: Date.now() }, cfg, home);
    const detail = ctx.detail ? ` [${ctx.detail}]` : '';
    log(home, `${ctx.source ?? '?'} ${event}${detail}${final && final !== event ? ` -> ${final}` : ''}${final ? '' : ' (skip)'}`);
    if (!final) return null;
    const item = pickSound(home, final, cfg);
    if (!item) return final;
    const ev = cfg.events[final];
    await play(item, cfg, PRIORITY_WAIT_MS[ev.priority] ?? 3000, home, cfg.volume * (ev.volume ?? 1));
    return final;
  } catch (e) {
    log(home, `error ${e?.stack ?? e}`);
    return null;
  }
}
