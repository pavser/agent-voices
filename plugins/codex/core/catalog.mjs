// The event catalog and default settings. Layers, last wins: these defaults, then the phrases of
// the active pack (~/.agent-voices/pack.json), then the user's ~/.agent-voices/config.json.

export const PRIORITY_WAIT_MS = { high: 8000, normal: 3000, low: 0 };
export const ORCA_DELAY_MS = 800;
export const AUDIO_EXTENSIONS = ['.wav', '.mp3', '.ogg', '.oga', '.opus', '.flac', '.m4a', '.aac', '.wma', '.aiff', '.aif'];

const ev = (title, group, priority, phrases, cooldownSec = 0) => ({ enabled: false, notify: false, volume: 1, title, group, priority, cooldownSec, phrases });

// On by default, with a sound and a notification: the agent finished, needs you, or hit a wall.
// Every other event is off until switched on in the settings.
export const KEY_EVENTS = ['done', 'done_long', 'all_done', 'permission', 'question', 'plan', 'limit', 'auth', 'error', 'tests_fail', 'danger'];

export const DEFAULT_CONFIG = {
  enabled: true,
  volume: 0.8,
  notifications: { enabled: true },
  tts: { enabled: true, voice: 'Microsoft Irina Desktop', macVoice: 'Milena', rate: -1, volume: 100 },
  player: { ffplay: '' },
  groupWindowSec: 4,
  doneLongSec: 300,
  annoyed: { prompts: 5, windowSec: 120 },
  night: { fromHour: 0, toHour: 5 },
  events: {
    ready: ev('Запустил сессию или агента', 'start', 'normal', ['Готов к работе.']),
    resume: ev('Вернулся к старой сессии', 'start', 'normal', ['Продолжаем.']),
    prompt: ev('Дал задачу', 'prompt', 'normal', ['Принято.']),
    done: ev('Закончил', 'finish', 'normal', ['Готово.']),
    done_long: ev('Закончил после долгой работы', 'finish', 'normal', ['Большая работа готова.']),
    all_done: ev('Закончили все агенты (Orca)', 'everyone', 'normal', ['Все агенты закончили.']),
    goodbye: ev('Сессия закрыта', 'end', 'low', ['До встречи.']),
    permission: ev('Просит разрешения', 'attention', 'high', ['Нужно твоё разрешение.']),
    question: ev('Задаёт вопрос или показывает форму', 'attention', 'high', ['У меня вопрос.']),
    plan: ev('План готов, ждёт одобрения', 'attention', 'high', ['План готов.']),
    idle: ev('Ждёт твоего ответа', 'attention', 'normal', ['Жду ответа.']),
    interrupt: ev('Ты прервал его', 'finish', 'normal', ['Остановился.']),
    limit: ev('Упёрся в лимит или биллинг', 'failure', 'high', ['Лимит исчерпан.']),
    limit_reset: ev('Лимит сбросился, работа продолжилась', 'start', 'normal', ['Лимит восстановлен.']),
    compact: ev('Сжимает контекст', 'compact', 'normal', ['Сжимаю контекст.']),
    auth: ev('Слетела авторизация', 'failure', 'high', ['Нужно войти заново.']),
    error: ev('Ошибка API или сервера', 'failure', 'high', ['Ошибка.']),
    tool_fail: ev('Упала команда в терминале', 'tool', 'low', ['Команда упала.'], 60),
    commit: ev('Сделал git commit', 'git', 'normal', ['Коммит готов.']),
    push: ev('Сделал git push', 'git', 'normal', ['Отправлено.']),
    tests_pass: ev('Тесты прошли', 'tests', 'normal', ['Тесты прошли.']),
    tests_fail: ev('Тесты упали', 'tests', 'high', ['Тесты упали.']),
    danger: ev('Опасная команда: rm -rf, reset --hard, push --force', 'attention', 'high', ['Осторожно, опасная команда.']),
    workspace_new: ev('Создан воркспейс или worktree', 'workspace', 'normal', ['Новый воркспейс.']),
    workspace_gone: ev('Воркспейс удалён (Orca)', 'workspace', 'normal', ['Воркспейс удалён.']),
    subagent_start: ev('Запустил субагента', 'subagents', 'low', ['Субагент запущен.'], 20),
    subagent_done: ev('Субагент закончил', 'subagents', 'low', ['Субагент готов.'], 60),
    web: ev('Ищет в интернете', 'web', 'low', ['Ищу в интернете.'], 60),
    model_switch: ev('Сменилась модель', 'start', 'normal', ['Модель сменилась.']),
    annoyed: ev('5 задач подряд за пару минут', 'prompt', 'normal', ['Помедленнее, пожалуйста.']),
    night: ev('Первая задача после полуночи', 'prompt', 'normal', ['Ночная смена.']),
  },
};

for (const key of KEY_EVENTS) Object.assign(DEFAULT_CONFIG.events[key], { enabled: true, notify: true });

export const EVENT_KEYS = Object.keys(DEFAULT_CONFIG.events);
