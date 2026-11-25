# Detecta la IP Wi-Fi vigente de la PC, la escribe en .env y reinicia la API.
# Ejecutar después de cambiar de red:
#   powershell -ExecutionPolicy Bypass -File scripts\actualizar-ip.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env"

$ip = Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi' |
      Where-Object { $_.IPAddress -notlike '169.254.*' -and $_.IPAddress -notlike '127.*' } |
      Select-Object -First 1 -ExpandProperty IPAddress
if (-not $ip) { throw "No se encontró IP Wi-Fi activa." }

$url = "http://$ip`:3000"
$texto = [IO.File]::ReadAllText($envFile)
$texto = [regex]::Replace($texto, '(?m)^MOBILE_API_URL=.*$', "MOBILE_API_URL=$url")
if (-not ($texto -match 'MOBILE_API_URL=')) {
    $texto = $texto.TrimEnd() + "`nMOBILE_API_URL=$url`n"
}
[IO.File]::WriteAllText($envFile, $texto, [Text.UTF8Encoding]::new($false))

"IP detectada: $ip"
"URL para el celular: $url"

$docker = "C:\Users\rosme\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe"
if (Test-Path $docker) {
    Push-Location $root
    try {
        & $docker compose up -d api | Out-Null
        "API reiniciada con la nueva IP."
    } finally {
        Pop-Location
    }
}
