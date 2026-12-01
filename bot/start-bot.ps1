# Windows: runs the bot and restarts it 30 seconds after it stops. Output goes to logs\bot.log.
# Start it hidden with start-bot-hidden.vbs (see the wiki's Bot Setup → Keeping it running).
Set-Location $PSScriptRoot

# Only one copy may run; a second one exits instead of fighting over the port.
$mutex = New-Object System.Threading.Mutex($false, 'Local\DiscordRollerBot')
if (-not $mutex.WaitOne(0)) { exit 0 }

New-Item -ItemType Directory -Force logs | Out-Null
$log = Join-Path $PSScriptRoot 'logs\bot.log'
$node = (Get-Command node -ErrorAction Stop).Source
while ($true) {
  "=== $(Get-Date -Format s) starting bot" | Out-File -Append -Encoding utf8 $log
  & $node src/index.js 2>&1 | ForEach-Object { "$_" } | Out-File -Append -Encoding utf8 $log
  "=== $(Get-Date -Format s) bot exited ($LASTEXITCODE); restarting in 30s" | Out-File -Append -Encoding utf8 $log
  Start-Sleep -Seconds 30
}
