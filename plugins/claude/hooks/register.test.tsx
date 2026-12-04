import { expect, test } from 'claude-code/testing'

const event = (key: string, title: string, volume: number, files: { name: string; muted: boolean }[] = []) => ({
  key,
  title,
  enabled: true,
  notify: key !== 'ready',
  volume,
  priority: 'normal',
  phrases: ['Готово.'],
  files,
})

const SETTINGS = {
  home: 'h',
  enabled: true,
  volume: 0.8,
  tts: { enabled: true, voice: 'v', macVoice: 'm' },
  notifications: { enabled: true },
  pack: null,
  packs: [{ id: 'warcraft3-ru', title: 'Warcraft III', description: '' }],
  events: [
    event('ready', 'Запустил сессию или агента', 1),
    event('done', 'Закончил', 0.5, [{ name: 'a.m4a', muted: false }, { name: 'b.m4a', muted: true }]),
    event('permission', 'Просит разрешения', 1),
  ],
}

const PANE = {
  plugin: 'agent-voices',
  component: 'Pane',
  requestId: 'agent-voices',
  props: { title: 'Голоса агентов', isFocused: false, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

test('/voices opens the pane; it lists work events and a press changes an event volume, on every surface', async ($, on) => {
  const calls: { method: string; params: any }[] = []
  let current: any = SETTINGS
  on('command.register', () => ({ value: { command: 'voices' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', (_, e) => {
    const [, , , method, params] = e.argv
    calls.push({ method: String(method), params: params ? JSON.parse(String(params)) : {} })
    if (method === 'update') {
      const patch = JSON.parse(String(params)).patch
      current = {
        ...current,
        events: current.events.map((ev: any) => (patch.events?.[ev.key] ? { ...ev, ...patch.events[ev.key] } : ev)),
      }
    }
    const ran = { exitCode: 0, stdout: `${JSON.stringify({ ok: true, result: current })}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    return { value: ran } as any
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const opened = await $.command.run({ command: 'voices', args: '' } as any)
  expect(opened.text).toBe('Панель «Голоса агентов» открыта.')
  expect(calls[0]?.method).toBe('read')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /^Закончил$/ }))?.text).toBe('Закончил')
    expect((await ui.find({ type: 'Text', text: /зв\./ }))?.text).toBe('1/2 зв.')
    await ui.press({ key: 'up-done' })
    expect(calls.at(-1)).toEqual({ method: 'update', params: { patch: { events: { done: { volume: surface === 'terminal' ? 0.6 : 0.7 } } } } })
    await ui.press({ key: 'bell-done' })
    expect(calls.at(-1)).toEqual({ method: 'update', params: { patch: { events: { done: { notify: surface === 'terminal' ? false : true } } } } })
    await ui.unmount()
  }
})
