# Plays one sound file (WPF MediaPlayer) or speaks one phrase (System.Speech), then exits.
# Called by player.mjs only when ffplay is not available, or for a phrase.
param(
  [string]$File = '',
  [string]$TextB64 = '',
  [string]$Voice = 'Microsoft Irina Desktop',
  [int]$Rate = -1,
  [double]$Volume = 0.8
)
$ErrorActionPreference = 'Stop'
try {
  if ($File) {
    Add-Type -AssemblyName PresentationCore
    $player = New-Object System.Windows.Media.MediaPlayer
    $player.Volume = [Math]::Max(0, [Math]::Min(1, $Volume))
    $player.Open([Uri]::new($File))
    $deadline = [DateTime]::Now.AddSeconds(3)
    while (-not $player.NaturalDuration.HasTimeSpan -and [DateTime]::Now -lt $deadline) { Start-Sleep -Milliseconds 50 }
    $player.Play()
    $ms = 4000
    if ($player.NaturalDuration.HasTimeSpan) { $ms = $player.NaturalDuration.TimeSpan.TotalMilliseconds + 250 }
    Start-Sleep -Milliseconds ([int][Math]::Min($ms, 15000))
    $player.Close()
  }
  elseif ($TextB64) {
    $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TextB64))
    Add-Type -AssemblyName System.Speech
    $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
    if ($Voice) { try { $synth.SelectVoice($Voice) } catch { } }
    $synth.Rate = [Math]::Max(-10, [Math]::Min(10, $Rate))
    $synth.Volume = [int][Math]::Max(0, [Math]::Min(100, $Volume * 100))
    $synth.Speak($text)
    $synth.Dispose()
  }
}
catch { exit 0 }
exit 0
