#!/usr/bin/env bash
# Agent Voices installer for macOS (and Linux). Safe to run again: it updates, and never deletes your
# sounds or rewrites your config.
#   ./install.sh [--pack <id>] [--library <folder>] [--skip-claude] [--skip-codex] [--skip-orca]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VOICES_HOME="${AGENT_VOICES_HOME:-$HOME/.agent-voices}"
DIST="$VOICES_HOME/dist"
PACK="" LIBRARY="" SKIP_CLAUDE=0 SKIP_CODEX=0 SKIP_ORCA=0

while [ $# -gt 0 ]; do
  case "$1" in
    --pack) PACK="$2"; shift 2 ;;
    --library) LIBRARY="$2"; shift 2 ;;
    --skip-claude) SKIP_CLAUDE=1; shift ;;
    --skip-codex) SKIP_CODEX=1; shift ;;
    --skip-orca) SKIP_ORCA=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

step() { printf '\033[36m==> %s\033[0m\n' "$1"; }
note() { [ -n "$1" ] && printf '    %s\n' "$1" || true; }
warn() { printf '\033[33m    %s\033[0m\n' "$1"; }
# Runs a tool and prints what it said, never stopping the installer on its exit code.
run() { local out; out="$("$@" 2>&1)" || true; note "$out"; }

step 'Checking Node.js'
command -v node >/dev/null || { echo 'Node.js 20 or newer is required: https://nodejs.org' >&2; exit 1; }
note "$(node --version)"

step 'Building plugins'
run node "$ROOT/tools/build.mjs"

step "Copying to $VOICES_HOME"
mkdir -p "$VOICES_HOME"
rsync -a --delete --exclude test --exclude .git --exclude node_modules "$ROOT/" "$DIST/"
rsync -a --delete "$ROOT/core/" "$VOICES_HOME/core/"
rsync -a --delete "$ROOT/packs/" "$VOICES_HOME/packs/"

step 'Sound folders and config.json'
FFPLAY="$(command -v ffplay || true)"
[ -n "$FFPLAY" ] && note "ffplay: $FFPLAY" || note 'ffplay not found: files play through afplay (wav, mp3, m4a, aiff, flac).'
run node "$ROOT/tools/setup-home.mjs" "$FFPLAY"
if [ "$(uname)" = "Darwin" ] && ! say -v '?' | grep -q '^Milena'; then
  note 'Russian system voice Milena is not installed: System Settings > Accessibility > Spoken Content > System voice > Manage Voices.'
fi

if [ "$(uname)" = "Darwin" ]; then
  note 'Notifications come from Script Editor (osascript): allow them in System Settings > Notifications if macOS asks.'
fi

if [ -n "$PACK" ]; then
  step "Pack $PACK"
  if [ -n "$LIBRARY" ]; then run node "$VOICES_HOME/core/voices.mjs" pack "$PACK" "$LIBRARY"; else run node "$VOICES_HOME/core/voices.mjs" pack "$PACK"; fi
fi

if [ "$SKIP_CLAUDE" = 0 ]; then
  step 'Claude Code'
  if command -v claude >/dev/null; then
    if claude plugin marketplace list 2>&1 | grep -q agent-voices; then run claude plugin marketplace update agent-voices; else run claude plugin marketplace add "$DIST"; fi
    out="$(claude plugin install agent-voices@agent-voices 2>&1 || true)"; note "$out"
    case "$out" in *already*) run claude plugin update agent-voices@agent-voices ;; esac
    note 'New sessions pick it up. Settings: /voices'
  else warn 'claude CLI not found, skipped.'; fi
fi

if [ "$SKIP_CODEX" = 0 ]; then
  step 'Codex'
  if command -v codex >/dev/null; then
    CFG="$HOME/.codex/config.toml"
    [ -f "$CFG" ] && [ ! -f "$CFG.bak-agent-voices" ] && cp "$CFG" "$CFG.bak-agent-voices" && note "Backup: $CFG.bak-agent-voices"
    codex plugin marketplace list 2>&1 | grep -q agent-voices || run codex plugin marketplace add "$DIST"
    run codex plugin add agent-voices@agent-voices
    warn 'Codex asks you once to trust the plugin hooks: /hooks in Codex CLI, or the hooks settings in the app.'
  else warn 'codex CLI not found, skipped.'; fi
fi

if [ "$SKIP_ORCA" = 0 ]; then
  step 'Orca'
  ORCA="$(command -v orca || true)"
  [ -z "$ORCA" ] && [ -x /Applications/Orca.app/Contents/Resources/bin/orca ] && ORCA=/Applications/Orca.app/Contents/Resources/bin/orca
  if [ -n "$ORCA" ]; then
    set +e; out="$("$ORCA" plugin install "$DIST/plugins/orca" 2>&1)"; code=$?; set -e
    if [ "$code" = 3 ]; then warn 'Orca asks you to approve the plugin: it runs its own code (plays sounds, shows the settings panel) and reads agent status.'; fi
    note "$out"
  else warn 'orca CLI not found, skipped.'; fi
fi

step 'Done'
note "Hear one:  node \"$VOICES_HOME/core/voices.mjs\" play permission"
note "Settings:  node \"$VOICES_HOME/core/voices.mjs\" ui"
