# ============================================================================
# Instala las APKs del SMRE en el celular conectado por USB.
# ----------------------------------------------------------------------------
# Uso:
#   .\instalar-apks.ps1
#
# Requisitos: celular conectado por USB con "Depuracion USB" activada y el
# permiso "Permitir depuracion USB" aceptado en la pantalla del telefono.
# ============================================================================

$ErrorActionPreference = "Stop"

$adb = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
if (-not (Test-Path $adb)) { throw "No se encontro adb.exe en $adb" }

$base = Split-Path -Parent $MyInvocation.MyCommand.Path
$apkChofer = Join-Path $base "smre-chofer-kotlin\app\build\outputs\apk\debug\app-debug.apk"
$apkCdl    = Join-Path $base "smre-cdl-kotlin\app\build\outputs\apk\debug\app-debug.apk"

foreach ($apk in @($apkChofer, $apkCdl)) {
    if (-not (Test-Path $apk)) { throw "No se encontro la APK: $apk" }
}

Write-Host ""
Write-Host "Conecte el celular por USB con la depuracion USB activada." -ForegroundColor Cyan
Write-Host "Luego pulse Enter..." -ForegroundColor DarkGray
Read-Host | Out-Null

Write-Host "Esperando al dispositivo..." -ForegroundColor Cyan
& $adb wait-for-device
$serial = (& $adb get-serialno).Trim()
Write-Host "Dispositivo: $serial" -ForegroundColor Green

Write-Host ""
Write-Host "Instalando app del responsable (2.2.6)..." -ForegroundColor Cyan
cmd /c "`"$adb`" -s $serial install -r `"$apkChofer`" 2>&1" | Out-String | Write-Host

Write-Host "Instalando app del CDL (1.0.6)..." -ForegroundColor Cyan
cmd /c "`"$adb`" -s $serial install -r `"$apkCdl`" 2>&1" | Out-String | Write-Host

Write-Host ""
Write-Host "Versiones instaladas:" -ForegroundColor Cyan
foreach ($paquete in @("bo.gob.ted.smre_chofer.debug", "bo.gob.ted.smre_cdl.debug")) {
    $v = cmd /c "`"$adb`" -s $serial shell dumpsys package $paquete 2>&1" | Select-String "versionName="
    Write-Host ("  {0,-34} {1}" -f $paquete, ($v | Select-Object -First 1))
}

Write-Host ""
Write-Host "Listo. Abra la app del responsable y compruebe que carga desde api.smre.site." -ForegroundColor Green
Write-Host ""
