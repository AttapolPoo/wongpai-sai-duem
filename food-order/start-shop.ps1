# Opens Pang Fruitzy to the internet from this computer, for free.
# Starts the shop server, then Tailscale Funnel, which gives this computer a fixed public HTTPS address.
# The address stays the same every time, so the printed QR keeps working.
# Stop with Ctrl+C or close this window (this closes the shop and turns Funnel off).
$ErrorActionPreference = 'Continue'
$app = $PSScriptRoot
Set-Location $app

$ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $ts) { $ts = 'C:\Program Files\Tailscale\tailscale.exe' }
if (-not (Test-Path $ts)) { Write-Host 'ไม่พบ Tailscale ติดตั้งด้วย: winget install Tailscale.Tailscale'; exit 1 }

$status = & $ts status --json 2>$null | ConvertFrom-Json
if (-not $status -or $status.BackendState -ne 'Running') { Write-Host 'Tailscale ยังไม่ได้เชื่อมต่อ: เปิดแอป Tailscale แล้ว login ก่อน'; exit 1 }
$base = 'https://' + $status.Self.DNSName.TrimEnd('.')

$env:NODE_ENV = 'production'
$env:PUBLIC_URL = $base  # links and QR codes on the admin page point here
$env:PORT = '8080'

Write-Host 'กำลัง build หน้าเว็บ...'
npm run build | Out-Null
if ($LASTEXITCODE -ne 0) { Write-Host 'build ไม่ผ่าน'; exit 1 }

$server = Start-Process node -ArgumentList '--disable-warning=ExperimentalWarning', 'server/index.ts' -WorkingDirectory $app -PassThru -WindowStyle Minimized
Start-Sleep -Seconds 2
if ($server.HasExited) { Write-Host 'เซิร์ฟเวอร์ร้านเปิดไม่ขึ้น (เช็ค STAFF_PIN ใน .env ว่าไม่ใช่ 1234)'; exit 1 }

try {
  & $ts funnel --bg 8080 | Out-Null
  if ($LASTEXITCODE -ne 0) { Write-Host 'เปิด Funnel ไม่สำเร็จ ลองรัน: tailscale funnel 8080 เพื่อดูสาเหตุ'; exit 1 }
  node --disable-warning=ExperimentalWarning scripts/shop-link.mjs $base
  Write-Host '  ร้านเปิดอยู่ กด Ctrl+C หรือปิดหน้าต่างนี้เพื่อปิดร้าน'
  Wait-Process -Id $server.Id
} finally {
  & $ts funnel reset 2>$null | Out-Null
  Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
  Write-Host 'ปิดร้านแล้ว'
}
