// Waits until startAt, then adds its own key to state.json through updateState.
import { updateState } from '../../core/state.mjs';
const [home, id, startAt] = process.argv.slice(2);
while (Date.now() < Number(startAt)) {}
updateState(home, (s) => {
  s.keys = { ...(s.keys ?? {}), [id]: true };
});
