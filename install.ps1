# Agent Voices installer for Windows (PowerShell 5.1+). Safe to run again: it updates, and never deletes
# your sounds or rewrites your config.
#   powershell -ExecutionPolicy Bypass -File install.ps1 [-Pack <id>] [-Library <folder>] [-SkipClaude] [-SkipCodex] [-SkipOrca]
# -Pack:    a pack from .\packs (e.g. warcraft3-ru) to make active.
# -Library: a folder with that pack's voice lines on your disk; they are copied into the event folders.
param(
  [string]$Pack = '',
  [string]$Library = '',
  [switch]$SkipClaude,
  [switch]$SkipCodex,
  [switch]$SkipOrca,
  [string]$CodexExe = '',
  [string]$OrcaExe = ''
)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$VoicesHome = Join-Path $env:USERPROFILE '.agent-voices'
$Dist = Join-Path $VoicesHome 'dist'

function Step($text) { Write-Host "==> $text" -ForegroundColor Cyan }
function Note($text) { if ($text) { Write-Host "    $text" } }
function Warn($text) { Write-Host "    $text" -ForegroundColor Yellow }

# Windows PowerShell turns a native tool's stderr into a terminating error under 'Stop'; collect it as text instead.
function Invoke-Native([string]$exe, [string[]]$argv) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $text = (& $exe @argv 2>&1 | ForEach-Object { "$_" }) -join "`n" }
  finally { $ErrorActionPreference = $prev }
  $code = $LASTEXITCODE
  $global:LASTEXITCODE = 0
  return @{ Out = $text.Trim(); Code = $code }
}

function Mirror($from, $to, [string[]]$excludeDirs = @()) {
  $rc = @($from, $to, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1')
  if ($excludeDirs.Count -gt 0) { $rc += '/XD'; $rc += $excludeDirs }
  & robocopy @rc | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE): $from -> $to" }
  $global:LASTEXITCODE = 0
}

function First-Existing([string[]]$paths) {
  foreach ($p in $paths) { if ($p -and (Test-Path $p)) { return (Resolve-Path $p).Path } }
  return $null
}

Step 'Checking Node.js'
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js 20 or newer is required: https://nodejs.org' }
Note (Invoke-Native $node @('--version')).Out

Step 'Building plugins'
Note (Invoke-Native $node @((Join-Path $Root 'tools\build.mjs'))).Out

Step "Copying to $VoicesHome"
New-Item -ItemType Directory -Force $VoicesHome | Out-Null
Mirror $Root $Dist @((Join-Path $Root 'test'), (Join-Path $Root '.git'), (Join-Path $Root 'node_modules'))
Mirror (Join-Path $Root 'core') (Join-Path $VoicesHome 'core')
Mirror (Join-Path $Root 'packs') (Join-Path $VoicesHome 'packs')

Step 'Sound folders and config.json'
$ffplay = (Get-Command ffplay -ErrorAction SilentlyContinue).Source
if ($ffplay) { Note "ffplay: $ffplay" } else { Note 'ffplay not found: files play through Windows MediaPlayer (wav, mp3, m4a, wma, flac).' }
Note (Invoke-Native $node @((Join-Path $Root 'tools\setup-home.mjs'), $(if ($ffplay) { $ffplay } else { '' }))).Out

Step 'Windows notifications'
# Registers the app id the toasts are shown for, so they read "Agent Voices" (per user, HKCU only).
$aumid = 'HKCU:\Software\Classes\AppUserModelId\AgentVoices'
New-Item -Path $aumid -Force | Out-Null
New-ItemProperty -Path $aumid -Name DisplayName -Value 'Agent Voices' -PropertyType String -Force | Out-Null
New-ItemProperty -Path $aumid -Name ShowInSettings -Value 1 -PropertyType DWord -Force | Out-Null
Note 'Toasts show as "Agent Voices". Turn them off per event in the settings, or in Windows Settings > System > Notifications.'

if ($Pack) {
  Step "Pack $Pack"
  $argv = @((Join-Path $VoicesHome 'core\voices.mjs'), 'pack', $Pack)
  if ($Library) { $argv += (Resolve-Path $Library).Path }
  Note (Invoke-Native $node $argv).Out
}

if (-not $SkipClaude) {
  Step 'Claude Code'
  $claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
  if (-not $claude) { Warn 'claude CLI not found, skipped.' }
  else {
    $known = (Invoke-Native $claude @('plugin', 'marketplace', 'list')).Out
    if ($known -match 'agent-voices') { Note (Invoke-Native $claude @('plugin', 'marketplace', 'update', 'agent-voices')).Out }
    else { Note (Invoke-Native $claude @('plugin', 'marketplace', 'add', $Dist)).Out }
    $r = Invoke-Native $claude @('plugin', 'install', 'agent-voices@agent-voices')
    Note $r.Out
    if ($r.Out -match 'already') { Note (Invoke-Native $claude @('plugin', 'update', 'agent-voices@agent-voices')).Out }
    Note 'New sessions pick it up. Settings: /voices'
  }
}

if (-not $SkipCodex) {
  Step 'Codex'
  $codex = First-Existing @($CodexExe, (Get-Command codex -ErrorAction SilentlyContinue).Source)
  if (-not $codex) {
    $codex = Get-ChildItem (Join-Path $env:APPDATA 'orca\agent-runtimes\codex') -Recurse -Filter codex.exe -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
  }
  if (-not $codex) { Warn 'codex CLI not found, skipped. Re-run with -CodexExe <path to codex.exe>.' }
  else {
    $cfg = Join-Path $env:USERPROFILE '.codex\config.toml'
    $bak = "$cfg.bak-agent-voices"
    if ((Test-Path $cfg) -and -not (Test-Path $bak)) { Copy-Item $cfg $bak; Note "Backup: $bak" }
    $known = (Invoke-Native $codex @('plugin', 'marketplace', 'list')).Out
    if ($known -notmatch 'agent-voices') { Note (Invoke-Native $codex @('plugin', 'marketplace', 'add', $Dist)).Out }
    Note (Invoke-Native $codex @('plugin', 'add', 'agent-voices@agent-voices')).Out
    Warn 'Codex asks you once to trust the plugin hooks: /hooks in Codex CLI, or the hooks settings in the app.'
    Note 'Settings: ask Codex to open the voice settings (the voice-settings skill).'
  }
}

if (-not $SkipOrca) {
  Step 'Orca'
  $orca = First-Existing @($OrcaExe, (Get-Command orca -ErrorAction SilentlyContinue).Source, (Join-Path $env:LOCALAPPDATA 'Programs\orca\resources\bin\orca.exe'))
  if (-not $orca) { Warn 'orca CLI not found, skipped.' }
  else {
    $r = Invoke-Native $orca @('plugin', 'install', (Join-Path $Dist 'plugins\orca'))
    if ($r.Code -eq 3) {
      Warn 'Orca asks you to approve the plugin: it runs its own code (plays sounds, shows the settings panel) and reads agent status.'
      Write-Host $r.Out
    } elseif ($r.Code -ne 0) { Warn $r.Out }
    else { Note $r.Out }
    Note 'Settings: the Agent Voices panel in the right sidebar. Turn Orca''s own notification sound off so it does not talk over yours.'
  }
}

Step 'Done'
Note "Hear one:  node `"$VoicesHome\core\voices.mjs`" play permission"
Note "Settings:  node `"$VoicesHome\core\voices.mjs`" ui"
