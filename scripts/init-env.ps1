# Generates .env with strong random secrets. Safe to re-run: it never overwrites an existing .env.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
if (Test-Path .env) { Write-Host '.env already exists - leaving it untouched.'; exit 0 }
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-Secret { $b = New-Object byte[] 24; $rng.GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
$out = Get-Content .env.example | ForEach-Object { if ($_ -match '^([A-Z_0-9]+)=CHANGE_ME$') { "$($Matches[1])=$(New-Secret)" } else { $_ } }
Set-Content -Path .env -Value $out -Encoding ascii
Write-Host 'Created .env with generated secrets. Keep it private.'
