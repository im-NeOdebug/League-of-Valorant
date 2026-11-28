$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    $env:Path += ";C:\Program Files\Git\cmd"
}

Write-Host "[Auto-Sync] Dang theo doi thay doi tai: $repo"
Write-Host "[Auto-Sync] Nhan Ctrl+C de dung."

while ($true) {
    Start-Sleep -Seconds 5
    $changes = git -C $repo status --porcelain
    if ($changes) {
        # Cho them 4s de cac file dang ghi xong han
        Start-Sleep -Seconds 4
        $ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
        Write-Host "[$ts] Phat hien thay doi -> dang commit & push..."
        git -C $repo add -A
        git -C $repo commit -m "Auto update: $ts" | Out-Null
        git -C $repo push origin main
    }
}
