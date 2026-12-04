// Agent Voices for Orca: plays a sound for agent and workspace events, and answers the settings
// panel. The sound logic is the shared core (../core), the same one the Claude Code and Codex
// plugins run. Hooks here only listen: every handler returns nothing, so Orca carries on as usual.
import type { OrcaWorkerApi } from 'orca/worker'
// @ts-ignore plain JavaScript core shared with the other plugins
import { dispatch } from '../core/dispatch.mjs'
// @ts-ignore
import { classifyCommand, commandOf, exitOk, isShellTool, outputOf } from '../core/classify.mjs'
// @ts-ignore
import { ORCA_DELAY_MS } from '../core/catalog.mjs'
// @ts-ignore
import { createOrcaTracker } from '../core/orca-tracker.mjs'
// @ts-ignore
import { handleRpc } from '../core/rpc.mjs'
// @ts-ignore
import { projectName } from '../core/notify.mjs'
// @ts-ignore
import { homeDir, loadConfig } from '../core/state.mjs'

// These agents greet with their own SessionStart hook (the Claude Code and Codex plugins).
const HAS_OWN_HOOKS = new Set(['claude', 'codex'])
const RPC_METHODS = ['read', 'update', 'mute', 'add', 'remove', 'preview', 'pack']

export default function activate(orca: OrcaWorkerApi): void {
  const tracker = createOrcaTracker()

  const showOnStatusBar = (event: string): void => {
    if (!orca.host.has('statusBar.update')) return
    const phrase = loadConfig(homeDir()).events[event]?.phrases?.[0] ?? event
    orca.host.call('statusBar.update', { id: 'voices', text: `Голос: ${phrase}` }).catch(() => undefined)
  }

  // Workspace names for notifications ("Orca · my-feature"), refreshed from Orca at most every 30 s.
  const names = new Map<string, string>()
  let namesAt = 0
  const nameOf = async (id: string | null | undefined): Promise<string | undefined> => {
    if (!id) return undefined
    if (!names.has(id) && Date.now() - namesAt > 30_000 && orca.host.has('workspace.list')) {
      namesAt = Date.now()
      try {
        const { workspaces } = await orca.host.call('workspace.list', {})
        for (const w of workspaces) names.set(w.id, w.name)
      } catch {}
    }
    return names.get(id)
  }

  const say = (event: string | null | undefined, key: string | undefined, where?: string): void => {
    if (!event) return
    void dispatch(event, { source: 'orca', sessionKey: `orca:${key ?? 'default'}`, where, delayMs: ORCA_DELAY_MS }).then(
      (played: string | null) => {
        if (played) showOnStatusBar(played)
        orca.log(`${event}${played && played !== event ? ` -> ${played}` : ''}${played ? '' : ' (skip)'}`)
      },
    )
  }

  // A done while other panes still look busy: they may have vanished (a closed tab). Ask Orca
  // whether any workspace still works; if none does, this was everybody's last done.
  const settle = async (event: string | null): Promise<string | null> => {
    if (event !== 'done' || tracker.busyCount() === 0 || !tracker.hadCrowd() || !orca.host.has('workspace.list')) return event
    try {
      const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
      const someoneWorks = workspaces.some((w) => w.status?.state === 'working' || w.status?.state === 'permission')
      return someoneWorks ? event : (tracker.settleIfIdle() ?? event)
    } catch {
      return event
    }
  }

  const baseName = (p: string): string | undefined => projectName(p)

  orca.events.on('agent.status.changed', async (p) => {
    const event = await settle(tracker.onStatus(p))
    if (event) say(event, p.paneKey, (await nameOf(p.workspaceListId ?? p.workspaceId)) ?? p.title)
  })
  orca.events.on('workspace.created', (p) => say('workspace_new', p.workspaceId, baseName(p.path)))
  orca.events.on('workspace.removed', (p) => {
    tracker.forgetWorkspace(p.workspaceId)
    say('workspace_gone', p.workspaceId, baseName(p.path))
  })

  orca.hooks.on('agent.launch.before', (e) => {
    if (!HAS_OWN_HOOKS.has(String(e.agent).toLowerCase())) say('ready', e.terminalId ?? e.agent)
    return undefined
  })
  orca.hooks.on('agent.tool.before', (e) => {
    if (isShellTool(e.tool)) void nameOf(e.workspaceId).then((where) => say(classifyCommand(commandOf(e.input)).pre, e.terminalId, where))
    return undefined
  })
  orca.hooks.on('agent.tool.after', (e) => {
    if (isShellTool(e.tool)) void nameOf(e.workspaceId).then((where) => say(classifyCommand(commandOf(e.input)).post(exitOk(e.output), outputOf(e.output)), e.terminalId, where))
    return undefined
  })

  // The settings panel (core/settings.html) calls these through orca.plugin.request.
  for (const method of RPC_METHODS) {
    orca.panels.handle(method, (input: unknown) => handleRpc(homeDir(), method, input ?? {}))
  }

  orca.commands.register('agent-voices.test', async () => {
    const played = await dispatch('permission', { source: 'orca', force: true })
    return played ? 'Звук проигран.' : 'Не получилось проиграть звук, смотри ~/.agent-voices/voices.log'
  })
}
