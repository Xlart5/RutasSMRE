<#
.SYNOPSIS
  Pruebas del flujo electoral de punta a punta en una base DESECHABLE.

.DESCRIPTION
  1. Compila la API y corre las pruebas unitarias (asignación, ruteo,
     capacidad, cronología).
  2. Crea la base `smre_e2e` en el contenedor smre-postgres y le aplica
     postgres/init/*.sql (incluye los ~840 recintos reales).
  3. Levanta dos API temporales con el código compilado contra esa base:
     una sin autenticación (puerto 3997) y otra con AUTH_ENABLED=true (3996).
  4. Ejecuta test/e2e-flujo.test.mjs (registro → mesas → maletas →
     asignación → verificación → UGLE → rutas → despliegue → GPS → cronología
     → seguridad).
  5. Borra los contenedores y la base de prueba (salvo -ConservarBase).

  La base de producción NO se toca. Requiere el stack levantado
  (docker compose up) y Node 20+.

.EXAMPLE
  .\scripts\pruebas-e2e.ps1
  .\scripts\pruebas-e2e.ps1 -ConservarBase   # para inspeccionar los datos
#>
param([switch]$ConservarBase)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot -Parent
$api = Join-Path $raiz 'api'
$red = 'smre-backend_smre-net'
$secreto = 'e2e-secreto-dispositivo-solo-pruebas-0123456789'

function Invoke-Psql([string]$base, [string]$sql) {
  # El SQL va por stdin: PowerShell 5.1 rompe las comillas anidadas.
  "SET client_min_messages = warning;`n$sql;" |
    docker exec -i smre-postgres sh -c "psql -q -v ON_ERROR_STOP=1 -U `$POSTGRES_USER -d $base"
  if ($LASTEXITCODE -ne 0) { throw "psql falló: $sql" }
}

function Remove-Contenedores {
  docker rm -f smre-api-e2e smre-api-e2e-auth 2>$null | Out-Null
}

Write-Host '== Compilando la API y corriendo pruebas unitarias' -ForegroundColor Cyan
Push-Location $api
try {
  npm run build | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'La API no compila' }
  node --test test/asignacion.test.mjs test/ruteo.test.mjs test/capacidad.test.mjs test/cronologia.test.mjs test/hora.test.mjs test/seguridad.test.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Fallaron pruebas unitarias' }
} finally { Pop-Location }

Write-Host '== Creando la base smre_e2e' -ForegroundColor Cyan
Remove-Contenedores
Invoke-Psql 'postgres' 'DROP DATABASE IF EXISTS smre_e2e WITH (FORCE)'
Invoke-Psql 'postgres' 'CREATE DATABASE smre_e2e'
# En PowerShell 5.1 el stderr de un programa con 2>&1 se vuelve excepción si
# ErrorActionPreference es Stop: aquí se revisan los errores a mano.
$ErrorActionPreference = 'Continue'
foreach ($f in Get-ChildItem (Join-Path $raiz 'postgres/init') -Filter '*.sql' | Sort-Object Name) {
  # 01-init.sql crea la base de Keycloak, que ya existe: ese error se ignora.
  $salida = Get-Content $f.FullName -Raw | docker exec -i smre-postgres sh -c 'psql -q -U "$POSTGRES_USER" -d smre_e2e' 2>&1
  $errores = $salida | Where-Object { "$_" -match 'ERROR' -and "$_" -notmatch 'keycloak_db' }
  if ($errores) { throw "Error aplicando $($f.Name): $errores" }
}
$ErrorActionPreference = 'Stop'

$urlBase = (docker inspect smre-api --format '{{range .Config.Env}}{{println .}}{{end}}' |
  Where-Object { $_ -like 'DATABASE_URL=*' }) -replace '^DATABASE_URL=', ''
$urlE2e = $urlBase -replace '/[^/?]+(\?|$)', '/smre_e2e$1'

try {
  Write-Host '== Levantando las API de prueba (3997 sin auth, 3996 con auth)' -ForegroundColor Cyan
  foreach ($c in @(@{ n = 'smre-api-e2e'; p = 3997; auth = 'false' }, @{ n = 'smre-api-e2e-auth'; p = 3996; auth = 'true' })) {
    docker run -d --name $c.n --network $red -p "$($c.p):3999" `
      -e PORT=3999 -e NODE_ENV=development -e "AUTH_ENABLED=$($c.auth)" `
      -e "DATABASE_URL=$urlE2e" -e "DEVICE_JWT_SECRET=$secreto" `
      -e DEVICE_HASH_PEPPER=e2e-pepper -e QR_SECRET=e2e-qr `
      -e STORAGE_DRIVER=local -e ACTAS_DIR=/tmp/actas `
      -v "${api}:/app:ro" -w /app node:20-alpine node dist/main | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "No se pudo iniciar $($c.n)" }
  }
  foreach ($p in 3997, 3996) {
    $lista = $false
    for ($i = 0; $i -lt 40 -and -not $lista; $i++) {
      try { Invoke-RestMethod "http://localhost:$p/health" -TimeoutSec 3 | Out-Null; $lista = $true } catch { Start-Sleep 3 }
    }
    if (-not $lista) { throw "La API de prueba en $p no respondió" }
  }

  Write-Host '== Prueba e2e del flujo' -ForegroundColor Cyan
  Push-Location $api
  try {
    $env:SMRE_BASE_URL = 'http://localhost:3997'
    $env:SMRE_BASE_URL_AUTH = 'http://localhost:3996'
    node --test test/e2e-flujo.test.mjs
    $codigo = $LASTEXITCODE
  } finally {
    Remove-Item Env:SMRE_BASE_URL, Env:SMRE_BASE_URL_AUTH -ErrorAction SilentlyContinue
    Pop-Location
  }
  if ($codigo -ne 0) {
    # Últimas líneas de la API: muestran la causa de un error 500.
    docker logs --tail 60 smre-api-e2e *> (Join-Path $env:TEMP "smre-e2e-api.log")
    Write-Host "Registro de la API: $(Join-Path $env:TEMP "smre-e2e-api.log")"
    throw 'Falló la prueba e2e'
  }
  Write-Host 'Todas las pruebas pasaron.' -ForegroundColor Green
} finally {
  Remove-Contenedores
  if (-not $ConservarBase) { Invoke-Psql 'postgres' 'DROP DATABASE IF EXISTS smre_e2e WITH (FORCE)' }
}
