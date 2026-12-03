<#
.SYNOPSIS
  Respaldo de PostgreSQL y de las actas del SMRE.

.DESCRIPTION
  Genera un dump comprimido de la base (formato custom de pg_dump) y un tar.gz
  del volumen de actas. Los archivos se guardan en smre-backend/backups con
  fecha y hora. No requiere detener los contenedores.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\backup.ps1
#>
param(
  [string]$Destino = (Join-Path $PSScriptRoot '..\backups'),
  [int]$RetenerDias = 14
)

$ErrorActionPreference = 'Stop'

$contenedor = 'smre-postgres'
$db = 'smre_db'
$usuario = 'smre_admin'
$volumenActas = 'smre-backend_actas_data'

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$Destino = [System.IO.Path]::GetFullPath($Destino)
New-Item -ItemType Directory -Force -Path $Destino | Out-Null

Write-Host "Respaldo SMRE -> $Destino"

# 1) Base de datos: se escribe dentro del contenedor y se copia al host para
#    evitar que PowerShell altere el flujo binario.
$tmp = "/tmp/smre_$stamp.dump"
docker exec $contenedor pg_dump -U $usuario -d $db -Fc -f $tmp
if ($LASTEXITCODE -ne 0) { throw 'pg_dump falló' }
$dump = Join-Path $Destino "smre_db_$stamp.dump"
docker cp "${contenedor}:$tmp" $dump
docker exec $contenedor rm -f $tmp | Out-Null
if (-not (Test-Path $dump) -or (Get-Item $dump).Length -lt 1024) {
  throw 'El dump de la base quedó vacío o incompleto'
}

# 2) Actas: tar.gz del volumen Docker.
$actas = Join-Path $Destino "actas_$stamp.tgz"
docker run --rm --mount "type=volume,source=$volumenActas,target=/data,readonly" `
  --mount "type=bind,source=$Destino,target=/backup" `
  alpine tar czf "/backup/actas_$stamp.tgz" -C /data .
if ($LASTEXITCODE -ne 0) { throw 'El respaldo de actas falló' }
if (-not (Test-Path $actas)) { throw 'No se generó el archivo de actas' }

# 3) Manifiesto con hashes para verificar integridad.
$manifiesto = Join-Path $Destino "manifiesto_$stamp.txt"
@(
  "fecha=$stamp"
  "base=$((Get-Item $dump).Length) bytes"
  "sha256_base=$((Get-FileHash $dump -Algorithm SHA256).Hash.ToLower())"
  "actas=$((Get-Item $actas).Length) bytes"
  "sha256_actas=$((Get-FileHash $actas -Algorithm SHA256).Hash.ToLower())"
) | Set-Content -Path $manifiesto -Encoding utf8

# 4) Retención.
$limite = (Get-Date).AddDays(-$RetenerDias)
Get-ChildItem $Destino -File | Where-Object { $_.LastWriteTime -lt $limite } |
  Remove-Item -Force

Write-Host "OK: $dump"
Write-Host "OK: $actas"
Write-Host "OK: $manifiesto"
