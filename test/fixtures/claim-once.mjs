// Waits until startAt, then tries one claim and prints 1 (won) or 0 (lost).
import { claim } from '../../core/state.mjs';
const [home, key, startAt] = process.argv.slice(2);
while (Date.now() < Number(startAt)) {}
process.stdout.write(claim(home, key, 4000, Date.now()) ? '1' : '0');
