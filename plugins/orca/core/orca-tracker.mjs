// Orca reports each agent pane's state (working / blocked / waiting / done). This turns state
// changes into events: a new task, a request for the person, the end of the work, and the end
// of everybody's work when two or more agents were busy at once.
//
// A pane can vanish while busy (its tab closed, its workspace removed) without ever reporting done.
// So a busy pane is forgotten when its workspace is removed, when it has said nothing for staleMs,
// or when Orca itself says no workspace is working (settleIfIdle, called by the worker).

const SIX_HOURS = 6 * 3600 * 1000;

export function createOrcaTracker({ staleMs = SIX_HOURS } = {}) {
  const last = new Map();
  const busy = new Map(); // paneKey -> { seenAt, workspaceId }
  let peak = 0;

  const prune = (now) => {
    for (const [pane, info] of busy) if (now - info.seenAt > staleMs) busy.delete(pane);
  };
  const finishIfIdle = (event) => {
    if (event === 'done' && busy.size === 0 && peak >= 2) event = 'all_done';
    if (busy.size === 0) peak = 0;
    return event;
  };

  return {
    onStatus(payload, now = Date.now()) {
      const { paneKey, state, mainAgent, workspaceId = null } = payload ?? {};
      if (!paneKey || !state) return null;
      const prev = last.get(paneKey);
      last.set(paneKey, state);
      // The pane that reports is alive, however long it was quiet: refresh it before pruning the rest.
      if (busy.has(paneKey)) busy.set(paneKey, { seenAt: now, workspaceId });
      prune(now);
      if (prev === state) return null;

      if (state === 'working' || state === 'blocked' || state === 'waiting') {
        busy.set(paneKey, { seenAt: now, workspaceId });
        peak = Math.max(peak, busy.size);
        if (state === 'blocked') return 'permission';
        if (state === 'waiting') return 'question';
        return prev === 'blocked' || prev === 'waiting' ? null : 'prompt';
      }

      if (state === 'done') {
        if (!busy.delete(paneKey)) return null;
        const outcome = mainAgent?.outcome;
        let event = 'done';
        if (outcome === 'failure') event = 'error';
        else if (outcome === 'cancellation' || outcome === 'interruption') event = 'interrupt';
        else if (outcome === 'superseded') event = null;
        return finishIfIdle(event);
      }
      return null;
    },

    forgetWorkspace(workspaceId) {
      for (const [pane, info] of busy) {
        if (info.workspaceId === workspaceId) {
          busy.delete(pane);
          last.delete(pane);
        }
      }
    },

    busyCount: () => busy.size,
    hadCrowd: () => peak >= 2,

    // Orca says nothing works any more: the panes still counted as busy are gone.
    settleIfIdle() {
      if (peak < 2) return null;
      busy.clear();
      peak = 0;
      return 'all_done';
    },
  };
}
