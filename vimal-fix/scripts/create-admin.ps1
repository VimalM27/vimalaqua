# Usage: .\scripts\create-admin.ps1 -Email you@example.com -Name "Your Name"   (prompts for the password)
param([Parameter(Mandatory)][string]$Email, [string]$Name = 'Platform Administrator')
Set-Location (Split-Path $PSScriptRoot -Parent)
$sec = Read-Host -AsSecureString 'Admin password (min 12 characters)'
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
docker compose exec -e ADMIN_EMAIL=$Email -e "ADMIN_PASSWORD=$pw" -e "ADMIN_NAME=$Name" backend node src/scripts/create-admin.js
