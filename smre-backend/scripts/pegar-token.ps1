# ============================================================================
# SMRE - Guarda el token del tunel de Cloudflare sin copiarlo por el chat.
# ----------------------------------------------------------------------------
# Uso (desde la carpeta smre-backend):
#   .\scripts\pegar-token.ps1
#
# 1. En Cloudflare, copie el token del tunel con el boton "Copy".
# 2. Ejecute este script y pegue el token cuando lo pida.
# 3. El script valida que este completo, lo guarda en .env.prod y reinicia
#    el contenedor del tunel.
#
# La validacion detecta el error tipico de una copia incompleta: el secreto
# del token es un UUID, asi que cualquier espacio o caracter raro lo delata.
# ============================================================================

param(
    [string]$Salida = ".env.prod",
    [switch]$NoReiniciar
)

$ErrorActionPreference = "Stop"

function Decodificar-Base64Url([string]$texto) {
    $b64 = $texto.Replace('-', '+').Replace('_', '/')
    switch ($b64.Length % 4) {
        2 { $b64 += '==' }
        3 { $b64 += '=' }
        1 { throw "longitud base64 invalida" }
    }
    return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64))
}

Write-Host ""
Write-Host "Token del tunel de Cloudflare" -ForegroundColor Cyan
Write-Host "Peguelo con clic derecho o Ctrl+V y pulse Enter." -ForegroundColor DarkGray
Write-Host ""

$token = (Read-Host "Token").Trim()
$token = $token.Trim('"').Trim("'")

if ([string]::IsNullOrWhiteSpace($token)) { throw "No se ingreso ningun token." }
if (-not $token.StartsWith("eyJ")) {
    throw "El token debe comenzar con 'eyJ'. Copie solo el valor del token, no el comando completo de docker."
}
if ($token -match '\s') { throw "El token contiene espacios o saltos de linea. Copielo de nuevo." }
if ($token -match '[^A-Za-z0-9_-]') { throw "El token contiene caracteres no permitidos. Copielo de nuevo." }

try { $json = Decodificar-Base64Url $token } catch { throw "El token no es base64 valido." }
try { $obj = $json | ConvertFrom-Json } catch { throw "El contenido del token no es JSON valido. Esta incompleto." }

foreach ($campo in @("a", "t", "s")) {
    if (-not $obj.$campo) { throw "Al token le falta el campo '$campo'. Esta incompleto." }
}
if ($obj.a -notmatch '^[0-9a-f]{32}$') { throw "El campo 'a' (cuenta) no es valido. Token incompleto." }
if ($obj.t -notmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') {
    throw "El campo 't' (identificador del tunel) no es valido. Token incompleto."
}

try { $secreto = Decodificar-Base64Url $obj.s } catch { throw "El secreto del token no es base64 valido." }
if ($secreto -notmatch '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') {
    throw "El secreto del token esta corrupto: no es un UUID valido. Copielo de nuevo desde Cloudflare."
}

Write-Host ""
Write-Host "Token valido" -ForegroundColor Green
Write-Host "  cuenta : $($obj.a)"
Write-Host "  tunel  : $($obj.t)"
Write-Host "  secreto: correcto"
Write-Host ""

$ruta = Join-Path (Get-Location) $Salida
if (-not (Test-Path $ruta)) {
    throw "No existe $Salida en $(Get-Location). Ejecute primero configurar-tunel.ps1."
}

$texto = [IO.File]::ReadAllText($ruta)
if ($texto -notmatch '(?m)^CLOUDFLARE_TUNNEL_TOKEN=') {
    throw "$Salida no tiene la linea CLOUDFLARE_TUNNEL_TOKEN. Ejecute primero configurar-tunel.ps1."
}

$tokenFinal = $token
$textoNuevo = [regex]::Replace(
    $texto,
    '(?m)^CLOUDFLARE_TUNNEL_TOKEN=.*$',
    { param($m) "CLOUDFLARE_TUNNEL_TOKEN=$tokenFinal" }
)
[IO.File]::WriteAllText($ruta, $textoNuevo, (New-Object System.Text.UTF8Encoding($false)))

$guardado = ([regex]::Match([IO.File]::ReadAllText($ruta), '(?m)^CLOUDFLARE_TUNNEL_TOKEN=(.*)$')).Groups[1].Value.TrimEnd("`r")
if ($guardado -ne $token) { throw "La escritura en $Salida no coincidio. Revise el archivo manualmente." }
Write-Host "[+] Token guardado en $Salida" -ForegroundColor Green

if ($NoReiniciar) {
    Write-Host "Reinicie el tunel cuando quiera con: docker compose -f docker-compose.prod.yml --env-file $Salida up -d --force-recreate --no-deps cloudflared"
    exit 0
}

Write-Host ""
Write-Host "Reiniciando el tunel..." -ForegroundColor Cyan
# Se invoca por cmd para que los avisos que docker escribe en stderr no se
# interpreten como errores de PowerShell y corten el script.
cmd /c "docker compose -f docker-compose.prod.yml --env-file $Salida up -d --force-recreate --no-deps cloudflared 2>&1" | Out-Null
Start-Sleep -Seconds 15

Write-Host "--- ultimos mensajes del tunel ---" -ForegroundColor Cyan
$log = cmd /c "docker logs smre-cloudflared --tail 25 2>&1" | Out-String
Write-Host $log

Write-Host ""
if ($log -match "Registered tunnel connection") {
    Write-Host "TUNEL CONECTADO" -ForegroundColor Green
    Write-Host "El sistema ya es accesible por HTTPS en los hostnames configurados." -ForegroundColor Green
} elseif ($log -match "Invalid tunnel secret") {
    Write-Host "EL TOKEN SIGUE SIENDO RECHAZADO" -ForegroundColor Red
    Write-Host "En Cloudflare, abra el tunel y use 'Refresh token'; copie el token nuevo y repita." -ForegroundColor Yellow
} else {
    Write-Host "Aun sin confirmacion. Espere unos segundos y revise con:" -ForegroundColor Yellow
    Write-Host "  docker logs smre-cloudflared --tail 30"
}
