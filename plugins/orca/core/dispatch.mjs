// From "this happened" to "say this": substitutions, cooldowns, de-duplication, playback.
import { PRIORITY_WAIT_MS } from './catalog.mjs';
import { describeNote, showNotification } from './notify.mjs';
import { pickSound, play } from './player.mjs';
import { claim, homeDir, loadConfig, log, updateState } from './state.mjs';

const ENDS_WORK = new Set(['done', 'limit', 'auth', 'error', 'interrupt']);
const SESSION_TTL_MS = 24 * 3600 * 1000;

const localDay = (time) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const enabled = (cfg, key) => cfg.events[key] && cfg.events[key].enabled !== false;
const notifies = (cfg, ev) => cfg.notifications?.enabled !== false && ev.notify === true;

// Which night `now` belongs to, or null outside the window. A window across midnight (22 to 5)
// is one night: its hours after midnight count as the evening before.
export function nightOf(now, { fromHour = 0, toHour = 5 } = {}) {
  const hour = new Date(now).getHours();
  if (fromHour <= toHour) return hour >= fromHour && hour < toHour ? localDay(now) : null;
  if (hour >= fromHour) return localDay(now);
  if (hour < toHour) return localDay(now - 24 * 3600 * 1000);
  return null;
}

function substitute(event, ctx, cfg, home) {
  const { now, sessionKey = 'default' } = ctx;
  if (event === 'prompt') {
    let result = 'prompt';
    updateState(home, (state) => {
      const sessions = Object.fromEntries(Object.entries(state.sessions ?? {}).filter(([, t]) => now - t < SESSION_TTL_MS));
      state.sessions = { ...sessions, [sessionKey]: now };
      const windowMs = (cfg.annoyed?.windowSec ?? 120) * 1000;
      let prompts = (state.prompts ?? []).filter((t) => now - t < windowMs);
      // The same prompt can arrive twice (a Claude hook and Orca's status); count it once.
      const sameAsLast = prompts.length > 0 && now - prompts[prompts.length - 1] < (cfg.groupWindowSec ?? 4) * 1000;
      if (!sameAsLast) {
        prompts.push(now);
        const night = nightOf(now, cfg.night);
        if (prompts.length >= (cfg.annoyed?.prompts ?? 5) && enabled(cfg, 'annoyed')) {
          result = 'annoyed';
          prompts = [];
        } else if (night && state.lastNight !== night && enabled(cfg, 'night')) {
          result = 'night';
          state.lastNight = night;
        }
      }
      state.prompts = prompts;
    });
    return result;
  }
  if (ENDS_WORK.has(event)) {
    let started;
    updateState(home, (state) => {
      started = state.sessions?.[sessionKey];
      if (started !== undefined) delete state.sessions[sessionKey];
    });
    if (started === undefined) return event;
    const long = now - started >= (cfg.doneLongSec ?? 300) * 1000;
    if (event === 'done' && long && enabled(cfg, 'done_long')) return 'done_long';
  }
  return event;
}

export function decide(event, ctx, cfg, home) {
  if (!cfg.enabled || !cfg.events[event]) return null;
  const final = substitute(event, ctx, cfg, home);
  const ev = cfg.events[final];
  if (!ev || (!ev.enabled && !notifies(cfg, ev))) return null;
  if (ev.cooldownSec > 0 && !claim(home, `event-${final}`, ev.cooldownSec * 1000, ctx.now)) return null;
  if (!claim(home, `group-${ev.group}`, (cfg.groupWindowSec ?? 4) * 1000, ctx.now)) return null;
  return final;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ctx: { source, sessionKey, where?, detail?, delayMs?, force?, home? }. force: play now, no gating and no
// notification (a preview). Never throws; returns the event it acted on.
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
    const ev = cfg.events[final];
    const item = ev.enabled || ctx.force ? pickSound(home, final, cfg) : null;
    const work = [];
    if (!ctx.force && notifies(cfg, ev)) work.push(showNotification(describeNote(final, ctx, item, cfg)));
    if (item) {
      work.push(
        play(item, cfg, PRIORITY_WAIT_MS[ev.priority] ?? 3000, home, cfg.volume * (ev.volume ?? 1)).then((ok) => {
          if (ok === false) log(home, `play failed: ${item.file ?? item.text}`);
        }),
      );
    }
    await Promise.all(work);
    return final;
  } catch (e) {
    log(home, `error ${e?.stack ?? e}`);
    return null;
  }
}
