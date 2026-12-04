export type VoicesFile = { name: string; muted: boolean }

export type VoicesEvent = {
  key: string
  title: string
  enabled: boolean
  notify: boolean
  volume: number
  priority: string
  phrases: string[]
  files: VoicesFile[]
}

export type VoicesSettings = {
  home: string
  enabled: boolean
  volume: number
  tts: { enabled: boolean; voice: string; macVoice: string }
  notifications: { enabled: boolean }
  pack: { id: string; title: string } | null
  packs: { id: string; title: string; description: string }[]
  events: VoicesEvent[]
}

declare module 'claude-code' {
  interface PluginState {
    'agent-voices': {
      settings: Shaped<VoicesSettings | null>
      group: Shaped<string>
      notice: Shaped<string>
    }
  }
}
