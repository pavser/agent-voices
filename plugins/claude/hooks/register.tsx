// The "Голоса агентов" pane beside the chat: /voices opens it. Every change goes through the shared
// core (`node core/voices.mjs rpc ...`), the same settings the Orca panel and the web page edit.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { VoicesSettings } from '../types'

const PANE = 'agent-voices'
const settings = atom({ plugin: 'agent-voices', key: 'settings' } as const, null as VoicesSettings | null, { shape: 'settings-1' })
const group = atom({ plugin: 'agent-voices', key: 'group' } as const, 'work', { shape: 'group-1' })
const notice = atom({ plugin: 'agent-voices', key: 'notice' } as const, '', { shape: 'notice-1' })

const GROUPS: { value: string; label: string; keys: string[] }[] = [
  { value: 'work', label: 'Работа', keys: ['ready', 'resume', 'prompt', 'done', 'done_long', 'all_done', 'goodbye'] },
  { value: 'attention', label: 'Ждёт тебя', keys: ['permission', 'question', 'plan', 'idle', 'danger', 'interrupt'] },
  { value: 'failure', label: 'Лимиты и ошибки', keys: ['limit', 'limit_reset', 'compact', 'auth', 'error', 'tool_fail'] },
  { value: 'git', label: 'Git и тесты', keys: ['commit', 'push', 'tests_pass', 'tests_fail'] },
  { value: 'other', label: 'Воркспейсы, субагенты', keys: ['workspace_new', 'workspace_gone', 'subagent_start', 'subagent_done', 'web', 'model_switch'] },
  { value: 'fun', label: 'Пасхалки', keys: ['annoyed', 'night'] },
]

const pct = (v: number) => `${Math.round(v * 100)}%`
const step = (v: number, d: number) => Math.round(Math.max(0, Math.min(1, v + d)) * 10) / 10

async function rpc($: EngineInterface, method: string, params: object = {}): Promise<any> {
  const script = `${$.plugin.root}/core/voices.mjs`
  const { stdout } = await $.process.run(['node', script, 'rpc', method, JSON.stringify(params)], { timeoutMs: 30000 })
  const last = stdout.trim().split('\n').pop() ?? ''
  const answer = JSON.parse(last)
  if (!answer.ok) throw new Error(answer.error)
  return answer.result
}

async function refresh($: EngineInterface): Promise<void> {
  try {
    const s = (await rpc($, 'read')) as VoicesSettings
    await update($, settings, () => s)
  } catch (err) {
    await update($, notice, () => `Не прочитал настройки: ${(err as Error).message}`)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'voices', description: 'Голоса агентов: звуки событий, громкость, паки' })
    return next(e)
  })

  on('command.run', { command: 'voices' }, async $ => {
    await refresh($)
    await $.ui.open({ id: PANE, title: 'Голоса агентов' })
    return { text: 'Панель «Голоса агентов» открыта.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Select } = $.ui.resolve(e)
    const s = await read($, settings)
    const current = await read($, group)
    const message = await read($, notice)
    if (!s) {
      void refresh($)
      return <Text dimColor>Загружаю настройки…</Text>
    }

    const act = (method: string, params: object, done?: string) => async () => {
      try {
        const r = await rpc($, method, params)
        if (r && r.events) await update($, settings, () => r as VoicesSettings)
        if (r && r.settings) await update($, settings, () => r.settings as VoicesSettings)
        await update($, notice, () => done ?? '')
      } catch (err) {
        await update($, notice, () => `Ошибка: ${(err as Error).message}`)
      }
    }
    const patchEvent = (key: string, change: object) => act('update', { patch: { events: { [key]: change } } })
    const openFull = async () => {
      try {
        const { stdout } = await $.process.run(['node', `${$.plugin.root}/core/voices.mjs`, 'ui'], { timeoutMs: 20000 })
        await update($, notice, () => `Полный редактор открыт в браузере: ${stdout.trim()}`)
      } catch (err) {
        await update($, notice, () => `Не открыл редактор: ${(err as Error).message}`)
      }
    }

    const shown = GROUPS.find(g => g.value === current) ?? GROUPS[0]!
    const events = shown.keys.map(k => s.events.find(ev => ev.key === k)).filter(Boolean) as VoicesSettings['events']

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1} alignItems="center">
          <Button key="all" label={s.enabled ? 'Звуки: вкл' : 'Звуки: выкл'} onPress={act('update', { patch: { enabled: !s.enabled } })} />
          <Button key="notify-all" label={s.notifications.enabled ? 'Уведомления: вкл' : 'Уведомления: выкл'} onPress={act('update', { patch: { notifications: { enabled: !s.notifications.enabled } } })} />
          <Text dimColor>громкость</Text>
          <Button key="vol-down" label="−" onPress={act('update', { patch: { volume: step(s.volume, -0.1) } })} />
          <Text tabular>{pct(s.volume)}</Text>
          <Button key="vol-up" label="+" onPress={act('update', { patch: { volume: step(s.volume, 0.1) } })} />
        </Box>
        <Select
          key="pack"
          label="Пак: "
          value={s.pack?.id ?? ''}
          options={[{ value: '', label: 'свои звуки' }, ...s.packs.map(p => ({ value: p.id, label: p.title }))]}
          onSelect={value => {
            if (value) void act('pack', { id: value }, 'Пак применён: фразы обновлены')()
          }}
        />
        <Select
          key="group"
          label="События: "
          value={shown.value}
          options={GROUPS.map(g => ({ value: g.value, label: g.label }))}
          onSelect={value => {
            void update($, group, () => value)
          }}
        />
        <Box flexDirection="column">
          {events.map(ev => {
            const audible = ev.files.filter(f => !f.muted).length
            return (
              <Box key={`row-${ev.key}`} flexDirection="row" gap={1} alignItems="center">
                <Button key={`on-${ev.key}`} label={ev.enabled ? '[x]' : '[ ]'} onPress={patchEvent(ev.key, { enabled: !ev.enabled })} />
                <Text dimColor={!ev.enabled}>{ev.title}</Text>
                <Text dimColor>{ev.files.length ? `${audible}/${ev.files.length} зв.` : 'голос'}</Text>
                <Button key={`bell-${ev.key}`} label={ev.notify ? '🔔' : '🔕'} onPress={patchEvent(ev.key, { notify: !ev.notify })} />
                <Button key={`play-${ev.key}`} label="▶" onPress={act('preview', { event: ev.key })} />
                <Button key={`down-${ev.key}`} label="−" onPress={patchEvent(ev.key, { volume: step(ev.volume, -0.1) })} />
                <Text tabular>{pct(ev.volume)}</Text>
                <Button key={`up-${ev.key}`} label="+" onPress={patchEvent(ev.key, { volume: step(ev.volume, 0.1) })} />
              </Box>
            )
          })}
        </Box>
        <Button key="full" label="Полный редактор: файлы, фразы, перетаскивание" onPress={openFull} />
        {message ? <Text dimColor>{message}</Text> : null}
      </Box>
    )
  })
}
