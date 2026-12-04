# Shows one Windows toast notification, silent (the sound is played separately), then exits.
# Title and body arrive base64-encoded UTF-8. AppId: the app the toast is shown for.
param(
  [string]$TitleB64 = '',
  [string]$BodyB64 = '',
  [string]$AppId = 'AgentVoices'
)
$ErrorActionPreference = 'Stop'
try {
  $title = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($TitleB64))
  $body = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($BodyB64))
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
  $t = [Security.SecurityElement]::Escape($title)
  $b = [Security.SecurityElement]::Escape($body)
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$t</text><text>$b</text></binding></visual><audio silent='true'/></toast>")
  $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
  $toast.Tag = 'agent-voices'
  $toast.Group = 'agent-voices'
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($AppId).Show($toast)
}
catch { exit 0 }
exit 0
