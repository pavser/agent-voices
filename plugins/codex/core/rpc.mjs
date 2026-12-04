// One entry point for every settings screen: the Orca panel (through its worker), the web page
// (through server.mjs) and the Claude Code pane (through `voices.mjs rpc`).
import { addSound, applyPack, preview, readSettings, removeSound, setFileMuted, updateSettings } from './settings.mjs';

const str = (v, what) => {
  if (typeof v !== 'string' || !v) throw new Error(`${what} is required`);
  return v;
};

export async function handleRpc(home, method, params = {}) {
  const p = params && typeof params === 'object' ? params : {};
  switch (method) {
    case 'read':
      return readSettings(home);
    case 'update':
      return updateSettings(home, p.patch ?? {});
    case 'mute':
      return setFileMuted(home, str(p.event, 'event'), str(p.name, 'name'), p.muted === true);
    case 'add':
      addSound(home, str(p.event, 'event'), str(p.name, 'name'), str(p.data, 'data'));
      return readSettings(home);
    case 'remove':
      removeSound(home, str(p.event, 'event'), str(p.name, 'name'));
      return readSettings(home);
    case 'preview':
      return { played: await preview(home, str(p.event, 'event'), typeof p.name === 'string' ? p.name : undefined) };
    case 'pack': {
      const report = applyPack(home, str(p.id, 'id'), typeof p.library === 'string' && p.library ? p.library : null);
      return { ...report, settings: readSettings(home) };
    }
    default:
      throw new Error(`unknown method: ${method}`);
  }
}
