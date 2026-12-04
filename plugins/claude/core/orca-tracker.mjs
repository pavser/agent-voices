// Orca reports each agent pane's state (working / blocked / waiting / done). This turns state
// changes into events: a new task, a request for the person, the end of the work, and the end
// of everybody's work when two or more agents were busy at once.

export function createOrcaTracker() {
  const last = new Map();
  const busy = new Set();
  let peak = 0;

  return {
    onStatus(payload) {
      const { paneKey, state, mainAgent } = payload ?? {};
      if (!paneKey || !state) return null;
      const prev = last.get(paneKey);
      last.set(paneKey, state);
      if (prev === state) return null;

      if (state === 'working' || state === 'blocked' || state === 'waiting') {
        busy.add(paneKey);
        peak = Math.max(peak, busy.size);
        if (state === 'blocked') return 'permission';
        if (state === 'waiting') return 'question';
        return prev === 'blocked' || prev === 'waiting' ? null : 'prompt';
      }

      if (state === 'done') {
        const wasBusy = busy.delete(paneKey);
        if (!wasBusy) return null;
        const outcome = mainAgent?.outcome;
        let event = 'done';
        if (outcome === 'failure') event = 'error';
        else if (outcome === 'cancellation' || outcome === 'interruption') event = 'interrupt';
        else if (outcome === 'superseded') event = null;
        if (event === 'done' && busy.size === 0 && peak >= 2) event = 'all_done';
        if (busy.size === 0) peak = 0;
        return event;
      }
      return null;
    },
  };
}
