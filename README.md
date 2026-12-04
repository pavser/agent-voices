# Agent Voices

Звуки и голоса на события ИИ-агентов в **Claude Code**, **Codex** и **Orca**. Агент взял задачу,
закончил, просит разрешения, упёрся в лимит, сделал коммит, уронил тесты — ты это слышишь.

- 31 событие, у каждого своя папка со звуками; на каждое срабатывание играет случайный файл.
- Нет файлов — фразу скажет голос системы.
- **Паки** раскладывают готовую библиотеку реплик по событиям. Первый пак — Warcraft III
  (русская озвучка), но плагин ни к чему не привязан: клади любые звуки.
- Настройки в каждой программе: панель в Orca, панель `/voices` в Claude Code, навык в Codex,
  и та же страница в любом браузере.
- Windows и macOS. Нужен Node.js 20+. [FFmpeg](https://ffmpeg.org) (`ffplay`) — по желанию, с ним играет любой формат.

## События

| Ключ (папка) | Когда | Где |
|---|---|---|
| `ready`, `resume`, `goodbye` | сессия запущена, продолжена, закрыта | Claude, Codex, Orca |
| `prompt` | дал задачу | Claude, Codex, Orca |
| `done` | закончил | Claude, Codex, Orca |
| `done_long` | закончил после работы дольше 5 минут | Claude, Codex, Orca |
| `all_done` | закончили все агенты, если работали двое и больше | Orca |
| `permission`, `question`, `plan`, `idle` | ждёт тебя: разрешение, вопрос, план, ответ | Claude, Codex, Orca |
| `interrupt` | ты прервал | Codex, Orca |
| `limit`, `limit_reset` | лимит запросов или биллинг; лимит сбросился | Claude |
| `auth`, `error` | слетела авторизация; ошибка API | Claude, Orca |
| `compact` | сжимает контекст | Claude, Codex |
| `tool_fail` | упала команда в терминале (не чаще раза в минуту) | Claude |
| `danger` | собирается выполнить `rm -rf`, `reset --hard`, `push --force` и т.п. | Claude, Codex, Orca |
| `commit`, `push` | `git commit` / `git push` прошёл | Claude, Codex, Orca |
| `tests_pass`, `tests_fail` | тесты прошли / упали | Claude, Codex, Orca |
| `workspace_new`, `workspace_gone` | создан / удалён воркспейс или worktree | Claude, Orca |
| `subagent_start`, `subagent_done` | субагент запущен / закончил | Claude, Codex |
| `web` | ищет в интернете (не чаще раза в минуту) | Claude, Codex |
| `model_switch` | сменилась модель | Claude |
| `annoyed` | пасхалка: 5 задач за 2 минуты | везде |
| `night` | пасхалка: первая задача после полуночи | везде |

Звуки не накладываются: одна реплика за раз, важные ждут очереди, мелкие пропускаются. Одно и то
же событие из двух источников (Claude внутри Orca) звучит один раз.

## Уведомления

К звуку приходит всплывающее уведомление системы: кто говорит, в каком проекте и что случилось.

```
Claude Code · agent-voices
Закончил
```

В настройках уведомления выключаются совсем или включаются для любого события (колокольчик), в том
числе без звука. На Windows они приходят от приложения «Agent Voices», на macOS — от Script Editor.

## Что включено по умолчанию

Только ключевые события, со звуком и уведомлением: закончил (и после долгой работы, и когда закончили
все), просит разрешения, задаёт вопрос, план готов, лимит, слетела авторизация, ошибка API, упали
тесты, опасная команда. Остальные выключены — включаются галочкой в настройках или
`node ~/.agent-voices/core/voices.mjs set <событие> on`.

## Установка

Windows:

```powershell
git clone https://github.com/pavser/agent-voices
cd agent-voices
powershell -ExecutionPolicy Bypass -File install.ps1
```

macOS:

```bash
git clone https://github.com/pavser/agent-voices && cd agent-voices
./install.sh
```

Установщик кладёт ядро и папки звуков в `~/.agent-voices`, ставит плагины в Claude Code и Codex и
готовит плагин для Orca. Два шага делаешь сам, это решения о доверии:

1. **Codex**: один раз доверь хуки плагина — `/hooks` в Codex CLI или настройки хуков в приложении.
2. **Orca**: выполни команду `orca plugin install ... --approve ap1-...`, которую напечатал установщик.
   Плагин запускает свой код (звуки и панель настроек) и читает статусы агентов. Встроенный звук
   уведомлений Orca лучше выключить.

На macOS для русских фраз поставь голос Milena: Системные настройки → Универсальный доступ →
Устный контент → Системный голос → Управление голосами.

## Свои звуки и паки

- Просто положи файлы (`.wav .mp3 .m4a .ogg .flac .aiff`) в `~/.agent-voices/sounds/<событие>/` или
  перетащи их на событие в настройках.
- Пак — это `packs/<id>/pack.json`: фразы для голоса системы и карта «событие → реплики из библиотеки».
  Звуков в паках нет. Укажи свою папку с репликами:

  ```powershell
  powershell -ExecutionPolicy Bypass -File install.ps1 -Pack warcraft3-ru -Library "D:\WC3 sounds"
  ```

  или в настройках: выбери пак, впиши папку, «Применить».
- Пак `warcraft3-ru` ждёт папку вида `<Раса>/.../<Юнит>/<реплика> <Юнит>, <Раса>. Warcraft 3.m4a`,
  например из своей копии игры. Звуки Warcraft III принадлежат Blizzard Entertainment и в репозиторий не входят.

Новый пак: скопируй `packs/warcraft3-ru`, поменяй `id`, `title`, фразы и карту
`"событие": [["Говорящий", "кусок реплики"], ...]`.

## Настройки

| Где | Как открыть |
|---|---|
| Orca | панель «Голоса агентов» в правой колонке |
| Claude Code | `/voices` — панель рядом с чатом |
| Codex | попроси «открой настройки голосов» (навык `voice-settings`): страница откроется во встроенном браузере |
| Любой браузер | `node ~/.agent-voices/core/voices.mjs ui` |

Там: всё вкл/выкл, общая громкость и громкость каждого события, прослушивание, свои файлы
перетаскиванием, выключение отдельных файлов, фразы для голоса системы, выбор пака.

Из терминала:

```bash
node ~/.agent-voices/core/voices.mjs list                  # что включено и сколько звуков
node ~/.agent-voices/core/voices.mjs play permission       # послушать событие
node ~/.agent-voices/core/voices.mjs set volume 60         # общая громкость
node ~/.agent-voices/core/voices.mjs set commit off        # выключить событие
node ~/.agent-voices/core/voices.mjs set done volume 40    # громкость события
```

Настройки лежат в `~/.agent-voices/config.json`, лог — `~/.agent-voices/voices.log`.

## Как устроено

- `core/` — ядро на Node без зависимостей: `classify.mjs` (JSON хука → событие), `dispatch.mjs`
  (подмены, кулдауны, дедупликация между процессами), `player.mjs` (ffplay, PowerShell/WPF, afplay, say),
  `settings.mjs` + `rpc.mjs` (то, что меняют экраны настроек), `server.mjs` + `settings.html` (страница настроек
  на 127.0.0.1 с токеном), `packs.mjs`.
- `plugins/claude` — хуки Claude Code и мод с панелью `/voices`; `plugins/codex` — хуки Codex и навык;
  `plugins/orca` — воркер Orca и панель (та же `settings.html`). `node tools/build.mjs` копирует ядро и навык в плагины.
- Тесты: `node --test "test/*.test.mjs"`, `orca plugin test plugins/orca`, `claude plugin test plugins/claude`.

## Лицензия

MIT для кода. Звуки в паках не распространяются; звуки Warcraft III принадлежат Blizzard Entertainment.
