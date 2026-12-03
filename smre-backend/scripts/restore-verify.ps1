<#
.SYNOPSIS
  Verifica un respaldo restaurándolo en una base temporal y extrayendo las actas.

.DESCRIPTION
  No toca la base de producción. Crea `smre_restore_verify`, restaura el dump,
  compara conteos de las tablas clave, extrae el tar de actas en una carpeta
  temporal y elimina todo al terminar.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\restore-verify.ps1 `
    -Dump .\backups\smre_db_20261203_120000.dump `
    -Actas .\backups\actas_20261203_120000.tgz
#>
param(
  [Parameter(Mandatory = $true)][string]$Dump,
  [string]$Actas,
  [string]$BaseVerificacion = 'smre_restore_verify'
)

$ErrorActionPreference = 'Stop'

$contenedor = 'smre-postgres'
$usuario = 'smre_admin'
$Dump = [System.IO.Path]::GetFullPath($Dump)
if (-not (Test-Path $Dump)) { throw "No existe el dump: $Dump" }

$tablas = @('recintos', 'maletas', 'maleta_eventos', 'dispositivos', 'cdl_operadores', 'rutas', 'puntos_gps', 'alertas')

function Contar([string]$tabla) {
  $sql = "SELECT to_regclass('public.$tabla') IS NOT NULL"
  $existe = docker exec $contenedor psql -U $usuario -d smre_db -t -A -c $sql
  if ($existe.Trim() -ne 't') { return 'n/a' }
  $n = docker exec $contenedor psql -U $usuario -d smre_db -t -A -c "SELECT count(*) FROM $tabla"
  return $n.Trim()
}

Write-Host 'Conteos en producción (referencia):'
$produccion = @{}
foreach ($t in $tablas) {
  $produccion[$t] = Contar $t
  Write-Host ("  {0,-16} {1}" -f $t, $produccion[$t])
}

Write-Host "Restaurando en base temporal $BaseVerificacion..."
docker exec $contenedor psql -U $usuario -d postgres -c "DROP DATABASE IF EXISTS $BaseVerificacion" | Out-Null
docker exec $contenedor psql -U $usuario -d postgres -c "CREATE DATABASE $BaseVerificacion" | Out-Null

$tmp = "/tmp/restore_verify.dump"
docker cp $Dump "${contenedor}:$tmp"
docker exec $contenedor pg_restore -U $usuario -d $BaseVerificacion --no-owner --no-privileges $tmp
$restoreCode = $LASTEXITCODE
docker exec $contenedor rm -f $tmp | Out-Null

if ($restoreCode -ne 0) {
  docker exec $contenedor psql -U $usuario -d postgres -c "DROP DATABASE IF EXISTS $BaseVerificacion" | Out-Null
  throw "pg_restore falló con código $restoreCode"
}

Write-Host 'Conteos en la restauración:'
$ok = $true
foreach ($t in $tablas) {
  $sql = "SELECT to_regclass('public.$t') IS NOT NULL"
  $existe = docker exec $contenedor psql -U $usuario -d $BaseVerificacion -t -A -c $sql
  if ($existe.Trim() -ne 't') {
    Write-Host ("  {0,-16} no existe" -f $t)
    if ($produccion[$t] -ne 'n/a') { $ok = $false }
    continue
  }
  $n = (docker exec $contenedor psql -U $usuario -d $BaseVerificacion -t -A -c "SELECT count(*) FROM $t").Trim()
  $igual = ($n -eq $produccion[$t])
  if (-not $igual) { $ok = $false }
  Write-Host ("  {0,-16} {1} {2}" -f $t, $n, $(if ($igual) { 'OK' } else { "DIFIERE (producción=$($produccion[$t]))" }))
}

docker exec $contenedor psql -U $usuario -d postgres -c "DROP DATABASE IF EXISTS $BaseVerificacion" | Out-Null

if ($Actas) {
  $Actas = [System.IO.Path]::GetFullPath($Actas)
  if (-not (Test-Path $Actas)) { throw "No existe el archivo de actas: $Actas" }
  $carpeta = [System.IO.Path]::GetDirectoryName($Actas)
  $nombre = [System.IO.Path]::GetFileName($Actas)
  # `tar tzf` valida el gzip y lista el contenido sin escribir en el host.
  $lista = docker run --rm --mount "type=bind,source=$carpeta,target=/backup,readonly" `
    alpine tar tzf "/backup/$nombre"
  if ($LASTEXITCODE -ne 0) { throw 'El archivo de actas está corrupto' }
  $archivos = ($lista | Where-Object { $_ -and -not $_.EndsWith('/') }).Count
  Write-Host "Actas: $archivos archivos verificados en el tar"
}

if (-not $ok) { throw 'La restauración no coincide con producción' }
Write-Host 'RESTAURACIÓN VERIFICADA'
