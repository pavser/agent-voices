---
name: voice-settings
description: Agent Voices settings — the sounds this agent plays on its own events (done, needs permission, limit, commit, tests...). Use when the user wants to open the voice/sound settings, change a sound's volume, turn an event's sound on or off, pick a sound pack, add their own sound files, or asks "настрой голоса", "открой настройки звуков", "сделай тише", "выключи звук на коммит".
---

# Agent Voices settings

Agent Voices plays a sound when the agent finishes, asks for permission, hits a limit, commits, runs
tests and so on. Its settings live in the user's home folder: `~/.agent-voices` (on Windows
`%USERPROFILE%\.agent-voices`). Change them only through the commands below, never by editing
its files by hand, and only what the user asked for.

`V` below means `node ~/.agent-voices/core/voices.mjs` (Windows PowerShell:
`node "$env:USERPROFILE\.agent-voices\core\voices.mjs"`).

## Open the settings screen

1. Run `V ui --no-open`. It starts the settings page in the background and prints its address
   (`http://127.0.0.1:<port>/`).
2. Open that address in the in-app browser if this app has one; otherwise run `V ui` instead, which
   opens the system browser.
3. Tell the user what they can do there: switch events on and off, set the master and per-event
   volume, listen, drop their own sound files onto an event, mute single files, edit the phrases
   the system voice says, choose a pack.

## Change things from the chat

| The user asks | Run |
| --- | --- |
| what is set up now | `V list` |
| louder / quieter overall | `V set volume <0-100>` |
| all sounds off / on | `V set off` / `V set on` |
| one event's sound off / on | `V set <event> off` / `V set <event> on` |
| pop-up notifications off / on | `V set notify off` / `V set notify on` |
| one event's notification off / on | `V set <event> notify off` / `V set <event> notify on` |
| one event louder / quieter | `V set <event> volume <0-100>` |
| what the system voice says for an event | `V set <event> phrase <text>` |
| hear an event | `V play <event>` |
| switch pack | `V pack <id> [folder with the pack's voice lines]` |
| add their own sound | copy the file into `~/.agent-voices/sounds/<event>/` (any of .wav .mp3 .m4a .ogg .flac .aiff) |

After a change, run `V list` and say in one line what is now set. Do not delete sound files: a
file the user wants gone is muted on the settings screen, or moved to `~/.agent-voices/trash/`.

## Events

| Key | When |
| --- | --- |
| `ready`, `resume`, `goodbye` | session started, resumed, closed |
| `prompt` | the user gave a task |
| `done`, `done_long`, `all_done` | finished; finished after 5+ minutes; every agent in Orca finished |
| `permission`, `question`, `plan`, `idle` | needs the user: permission, a question, a plan to approve, waiting for an answer |
| `interrupt` | the user stopped it |
| `limit`, `limit_reset`, `auth`, `error` | rate or billing limit, limit reset, signed out, API error |
| `compact` | compacting the context |
| `tool_fail`, `danger` | a terminal command failed; about to run rm -rf, reset --hard, push --force |
| `commit`, `push`, `tests_pass`, `tests_fail` | git and test results |
| `workspace_new`, `workspace_gone` | a workspace or worktree created or removed |
| `subagent_start`, `subagent_done`, `web`, `model_switch` | subagents, web search, model change |
| `annoyed`, `night` | easter eggs: five tasks in two minutes; first task after midnight |

Packs: `V list` names the active one; the settings screen lists those installed. The `warcraft3-ru`
pack ships no audio: it needs a folder with the user's own Warcraft III voice lines.
