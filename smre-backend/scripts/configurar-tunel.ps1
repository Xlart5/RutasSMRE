# ============================================================================
# SMRE - Configura el despliegue por tunel nombrado de Cloudflare.
# ----------------------------------------------------------------------------
# Requisitos previos (se hacen una sola vez en el panel de Cloudflare):
#   1. El dominio agregado a Cloudflare con los nameservers activos.
#   2. Un tunel creado en Zero Trust -> Networks -> Tunnels (tipo Cloudflared).
#   3. Un token de ese tunel.
#
# Uso:
#   .\scripts\configurar-tunel.ps1 -Dominio smre-electoral.com -TunnelToken "eyJhIjoi..."
#
# Genera .env.prod completo, con hosts, URLs publicas, contrasenas aleatorias
# y el token del tunel. Al final imprime los Public Hostnames que hay que
# registrar en el panel de Cloudflare.
# ============================================================================

param(
    [Parameter(Mandatory = $true)][string]$Dominio,
    [Parameter(Mandatory = $true)][string]$TunnelToken,
    [string]$AcmeEmail,
    [string]$Salida = ".env.prod"
)

$ErrorActionPreference = "Stop"

$Dominio = $Dominio.Trim().TrimEnd('.').ToLower()
if ($Dominio -notmatch '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$') {
    throw "El dominio '$Dominio' no tiene un formato valido (ejemplo: smre-electoral.com)."
}
if ([string]::IsNullOrWhiteSpace($TunnelToken)) {
    throw "El token del tunel esta vacio."
}
if (-not $AcmeEmail) { $AcmeEmail = "admin@$Dominio" }

$scriptPreparar = Join-Path $PSScriptRoot "preparar-produccion.ps1"
if (-not (Test-Path $scriptPreparar)) {
    throw "No se encontro preparar-produccion.ps1 junto a este script."
}

Write-Host ""
Write-Host "Generando configuracion para $Dominio ..." -ForegroundColor Cyan
& $scriptPreparar -Dominio $Dominio -AcmeEmail $AcmeEmail -Salida $Salida

# Insertar el token del tunel en el archivo generado.
$ruta = Join-Path (Get-Location) $Salida
$texto = [IO.File]::ReadAllText($ruta)
if ($texto -match 'CLOUDFLARE_TUNNEL_TOKEN=') {
    $texto = $texto -replace 'CLOUDFLARE_TUNNEL_TOKEN=.*', "CLOUDFLARE_TUNNEL_TOKEN=$TunnelToken"
} else {
    $texto = $texto.TrimEnd() + "`r`n`r`n# Token del tunel de Cloudflare`r`nCLOUDFLARE_TUNNEL_TOKEN=$TunnelToken`r`n"
}
[IO.File]::WriteAllText($ruta, $texto, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "[+] Token del tunel guardado en $Salida" -ForegroundColor Green

$webHost  = $Dominio
$apiHost  = "api.$Dominio"
$authHost = "auth.$Dominio"
$grafHost = "grafana.$Dominio"

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host " Public Hostnames que debe crear en Cloudflare" -ForegroundColor Cyan
Write-Host " (Zero Trust -> Networks -> Tunnels -> su tunel -> Public Hostname)" -ForegroundColor Cyan
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "  Subdominio          Tipo   URL del servicio"
Write-Host "  ------------------  -----  ----------------"
Write-Host ("  {0,-19} HTTP   web:3001" -f $webHost)
Write-Host ("  {0,-19} HTTP   api:3000" -f $apiHost)
Write-Host ("  {0,-19} HTTP   keycloak:8080" -f $authHost)
Write-Host ("  {0,-19} HTTP   grafana:3000" -f $grafHost)
Write-Host ""
Write-Host "Luego levante el stack con:" -ForegroundColor Yellow
Write-Host "  docker compose -f docker-compose.prod.yml --env-file $Salida --profile tunel up -d --build" -ForegroundColor Yellow
Write-Host ""
Write-Host "Verifique:" -ForegroundColor Yellow
Write-Host "  curl https://$apiHost/health" -ForegroundColor Yellow
Write-Host ""
Write-Host "Recuerde registrar la redireccion del panel en Keycloak:" -ForegroundColor Yellow
Write-Host "  `$env:PUBLIC_WEB_URL='https://$webHost'; .\scripts\keycloak-provision.ps1" -ForegroundColor Yellow
Write-Host ""
