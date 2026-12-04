// @ts-nocheck Node APIs are used directly; Orca runs this test in Node.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as main from './worker'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentvoices-orca-'))
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ tts: { enabled: false } }))
process.env.AGENT_VOICES_HOME = home

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const logText = () => {
  try {
    return fs.readFileSync(path.join(home, 'voices.log'), 'utf8')
  } catch {
    return ''
  }
}

test('agent status, workspace events and tool hooks reach the shared core; hooks never block', async () => {
  const worker = await mountWorker(main)
  await worker.emit('agent.status.changed', { workspaceId: null, paneKey: 'p1', state: 'working', receivedAt: Date.now() })
  const tool = { agent: 'claude', workspaceId: null, terminalId: 't1', tool: 'Bash', input: { command: 'git push --force' } }
  assert.equal((await worker.hooks.fire('agent.tool.before', tool)).kind, 'continue')
  await worker.emit('workspace.created', { workspaceId: 'w1', kind: 'worktree', path: 'C:/x', branch: 'b' })
  const launch = { agent: 'claude', workspaceId: null, workspaceKind: null, command: 'claude', env: {} }
  assert.equal((await worker.hooks.fire('agent.launch.before', launch)).kind, 'continue')
  await sleep(2500)
  const log = logText()
  assert.match(log, /orca prompt/)
  assert.match(log, /orca danger/)
  assert.match(log, /orca workspace_new/)
  assert.doesNotMatch(log, /orca ready/, 'claude greets with its own hook')
  await worker.deactivate()
})

test('the settings panel reads and changes settings through the worker', async () => {
  const worker = await mountWorker(main)
  const s = await worker.request('read', {})
  assert.equal(s.events.length, 31)
  const changed = await worker.request('update', { patch: { events: { done: { volume: 0.3 } } } })
  assert.equal(changed.events.find((e) => e.key === 'done').volume, 0.3)
  await worker.deactivate()
})

test('a pane that vanished while busy does not stop all_done once Orca says nothing works', async () => {
  const host = mockHost({ results: { 'workspace.list': { workspaces: [{ id: 'w1', kind: 'worktree', name: 'w1', path: 'C:/w1', branch: 'b', hostId: 'local', status: { state: 'done', unread: false, terminalCount: 1, lastActivityAt: null } }], truncated: false } } })
  const worker = await mountWorker(main, { host })
  const status = (paneKey, state, extra = {}) => worker.emit('agent.status.changed', { workspaceId: null, paneKey, state, receivedAt: Date.now(), ...extra })
  await status('a', 'working')
  await status('ghost', 'working')
  await status('a', 'done', { mainAgent: { state: 'done', outcome: 'success', stateStartedAt: Date.now() } })
  await sleep(1500)
  assert.match(logText(), /orca all_done/)
  await worker.deactivate()
})
