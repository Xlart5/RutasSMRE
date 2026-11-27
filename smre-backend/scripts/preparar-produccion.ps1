# ============================================================================
# SMRE - Genera el archivo .env.prod con hosts y contrasenas aleatorias.
# ----------------------------------------------------------------------------
# Ejemplos:
#   .\scripts\preparar-produccion.ps1 -Dominio smre.tedcochabamba.gob.bo
#   .\scripts\preparar-produccion.ps1 -Ip 203.0.113.7
#   .\scripts\preparar-produccion.ps1 -IpAuto
#   .\scripts\preparar-produccion.ps1 -IpAuto -AcmeEmail admin@ted.gob.bo
#
# -Ip / -IpAuto generan los hosts con sslip.io, que resuelve cualquier IP sin
# configurar DNS:  203.0.113.7 -> 203-0-113-7.sslip.io
#
# IMPORTANTE: sslip.io solo funciona si la maquina tiene IP publica REAL y los
# puertos 80 y 443 llegan a ella. Detras de un router, NAT o CGNAT no conecta.
# En red interna use un tunel de Cloudflare (ver DESPLIEGUE.md, modo "tunel").
# ============================================================================

param(
    [string]$Dominio,
    [string]$Ip,
    [switch]$IpAuto,
    [string]$AcmeEmail = "admin@example.com",
    [string]$Salida = ".env.prod"
)

$ErrorActionPreference = "Stop"

if ($IpAuto) {
    if ($Dominio -or $Ip) { throw "Use solo uno: -Dominio, -Ip o -IpAuto." }
    Write-Host "[i] Detectando IP publica..." -ForegroundColor Cyan
    try {
        $Ip = (Invoke-RestMethod -Uri "https://api.ipify.org?format=text" -TimeoutSec 20).Trim()
    } catch {
        throw "No se pudo detectar la IP publica. Indiquela manualmente con -Ip."
    }
    Write-Host "[i] IP publica detectada: $Ip" -ForegroundColor Green
}

if (-not $Dominio -and -not $Ip) {
    throw "Indique -Dominio <dominio>, -Ip <ip-publica> o -IpAuto."
}
if ($Dominio -and $Ip) {
    throw "Use solo uno: -Dominio o -Ip."
}

if ($Ip) {
    if ($Ip -notmatch '^\d{1,3}(\.\d{1,3}){3}$') {
        throw "La IP '$Ip' no tiene formato IPv4 valido."
    }
    $base = ($Ip -replace '\.', '-') + ".sslip.io"
} else {
    $base = $Dominio.Trim().TrimEnd('.').ToLower()
}

$webHost  = $base
$apiHost  = "api.$base"
$authHost = "auth.$base"
$grafHost = "grafana.$base"

# Alfanumerico: evita problemas de codificacion dentro de DATABASE_URL y REDIS_URL.
function Nueva-Clave([int]$largo = 48) {
    $chars = (48..57) + (65..90) + (97..122)
    -join ($chars | Get-Random -Count $largo | ForEach-Object { [char]$_ })
}

$contenido = @"
# ============================================================================
# Generado por scripts/preparar-produccion.ps1
# NO subir este archivo a Git.
# ============================================================================

# ------------------------------------------------------------------ HOSTS
WEB_HOST=$webHost
API_HOST=$apiHost
AUTH_HOST=$authHost
GRAFANA_HOST=$grafHost

ACME_EMAIL=$AcmeEmail

# --------------------------------------------------------- URLS PUBLICAS
AUTH_ISSUER=https://$authHost/realms/smre
PUBLIC_KEYCLOAK_URL=https://$authHost
MOBILE_API_URL=https://$apiHost

# ------------------------------------------------------------- SEGURIDAD
POSTGRES_PASSWORD=$(Nueva-Clave 32)
REDIS_PASSWORD=$(Nueva-Clave 32)
JWT_SECRET=$(Nueva-Clave 64)
DEVICE_JWT_SECRET=$(Nueva-Clave 64)
DEVICE_HASH_PEPPER=$(Nueva-Clave 64)
QR_SECRET=$(Nueva-Clave 64)

# --------------------------------------------------------------- Keycloak
KEYCLOAK_REALM=smre
KEYCLOAK_ADMIN_PASSWORD=$(Nueva-Clave 24)

# ---------------------------------------------------------------- Grafana
GRAFANA_ADMIN_USER=admin
GRAFANA_ADMIN_PASSWORD=$(Nueva-Clave 24)

# ------------------------------------------------------ Almacenamiento
STORAGE_DRIVER=local

# ---------------------------------------------- Ruteo por calles (OSRM)
OSRM_URL=
"@

$destino = Join-Path (Get-Location) $Salida
Set-Content -Path $destino -Value $contenido -Encoding UTF8

Write-Host ""
Write-Host "Archivo generado: $destino" -ForegroundColor Green
Write-Host ""
Write-Host "URLs publicas que debe configurar en el DNS:" -ForegroundColor Cyan
Write-Host "  Panel web : https://$webHost"
Write-Host "  API       : https://$apiHost"
Write-Host "  Keycloak  : https://$authHost"
Write-Host "  Grafana   : https://$grafHost"
Write-Host ""
Write-Host "Recuerde abrir los puertos 80 y 443 del servidor." -ForegroundColor Yellow
Write-Host "Las contrasenas quedaron guardadas en $Salida" -ForegroundColor Yellow
