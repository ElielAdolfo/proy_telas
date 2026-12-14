# ============================================================================
# SISTEMA MODULAR - COMPILADOR ANDROID
# ============================================================================
# [1] HELP: muestra selector HELP / PROD
# [2] PROD: muestra solamente PROD
#
# Genera el APK en la raíz:
#   app-debug.apk
#
# Reemplaza el APK anterior solamente cuando la nueva compilación termina.
# ============================================================================
# como ejecutarlo:
#     .\compilar-android.ps1
# La primera vez, si Windows bloquea la ejecución de scripts, ejecuta:
# Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ProjectRoot

$apkOrigen = Join-Path $ProjectRoot "android\app\build\outputs\apk\debug\app-debug.apk"
$apkDestino = Join-Path $ProjectRoot "app-debug.apk"
$apkTemporal = Join-Path $ProjectRoot "app-debug.new.apk"

Clear-Host

Write-Host ""
Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "          SISTEMA MODULAR - ANDROID" -ForegroundColor Cyan
Write-Host "====================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Selecciona el entorno que deseas compilar:" -ForegroundColor White
Write-Host ""
Write-Host "  [1] HELP - Pruebas" -ForegroundColor Yellow
Write-Host "  [2] PROD - Produccion" -ForegroundColor Green
Write-Host "  [0] SALIR" -ForegroundColor Red
Write-Host ""

$opcion = Read-Host "Selecciona una opcion"

if ($opcion -eq "0") {
    Write-Host "Compilacion cancelada." -ForegroundColor Yellow
    return
}

while ($opcion -notin @("1", "2")) {
    Write-Host "Opcion no valida." -ForegroundColor Red
    $opcion = Read-Host "Selecciona 1, 2 o 0"

    if ($opcion -eq "0") {
        Write-Host "Compilacion cancelada." -ForegroundColor Yellow
        return
    }
}

if ($opcion -eq "1") {
    $entorno = "help"
    $nombreEntorno = "HELP"
    $colorEntorno = "Yellow"
}
else {
    $entorno = "prod"
    $nombreEntorno = "PROD"
    $colorEntorno = "Green"
}

$huboError = $false

try {

    Write-Host ""
    Write-Host "====================================================" -ForegroundColor Cyan
    Write-Host " COMPILANDO ENTORNO: $nombreEntorno" -ForegroundColor $colorEntorno
    Write-Host "====================================================" -ForegroundColor Cyan

    # --------------------------------------------------
    # PASO 1: COMPILAR REACT / VITE
    # --------------------------------------------------

    Write-Host ""
    Write-Host "[1/4] Compilando aplicacion React..." -ForegroundColor Cyan

    # IMPORTANTE:
    # Se ejecuta Vite directamente para evitar que npm
    # interprete "prod" como una carpeta del proyecto.
    & npx vite build "--mode=$entorno"

    if ($LASTEXITCODE -ne 0) {
        throw "Error al compilar React con el entorno $nombreEntorno."
    }

    Write-Host "Compilacion React correcta." -ForegroundColor Green

    # --------------------------------------------------
    # PASO 2: SINCRONIZAR CAPACITOR
    # --------------------------------------------------

    Write-Host ""
    Write-Host "[2/4] Sincronizando Capacitor con Android..." -ForegroundColor Cyan

    & npx cap sync android

    if ($LASTEXITCODE -ne 0) {
        throw "Error al sincronizar Capacitor."
    }

    Write-Host "Sincronizacion correcta." -ForegroundColor Green

    # --------------------------------------------------
    # PASO 3: GENERAR APK DEBUG
    # --------------------------------------------------

    Write-Host ""
    Write-Host "[3/4] Generando APK Android..." -ForegroundColor Cyan

    $gradle = Join-Path $ProjectRoot "android\gradlew.bat"

    if (!(Test-Path $gradle -PathType Leaf)) {
        throw "No se encontro el archivo gradlew.bat."
    }

    & $gradle -p android assembleDebug

    if ($LASTEXITCODE -ne 0) {
        throw "Error al generar el APK Android."
    }

    if (!(Test-Path $apkOrigen -PathType Leaf)) {
        throw "No se encontro el APK generado: $apkOrigen"
    }

    Write-Host "APK generado correctamente." -ForegroundColor Green

    # --------------------------------------------------
    # PASO 4: REEMPLAZAR APK EN LA RAIZ
    # --------------------------------------------------

    Write-Host ""
    Write-Host "[4/4] Copiando APK a la raiz del proyecto..." -ForegroundColor Cyan

    # Crear primero una copia temporal del APK nuevo.
    if (Test-Path $apkTemporal) {
        Remove-Item -LiteralPath $apkTemporal -Force
    }

    Copy-Item `
        -LiteralPath $apkOrigen `
        -Destination $apkTemporal `
        -Force

    if (!(Test-Path $apkTemporal -PathType Leaf)) {
        throw "No se pudo preparar la copia temporal del APK."
    }

    # Reemplazar el APK anterior.
    if (Test-Path $apkDestino) {
        Remove-Item -LiteralPath $apkDestino -Force
        Write-Host "APK anterior eliminado." -ForegroundColor Yellow
    }

    Move-Item `
        -LiteralPath $apkTemporal `
        -Destination $apkDestino `
        -Force

    if (!(Test-Path $apkDestino -PathType Leaf)) {
        throw "No se pudo guardar el APK en la raiz."
    }

    # --------------------------------------------------
    # FINALIZADO
    # --------------------------------------------------

    $peso = (Get-Item $apkDestino).Length / 1MB
    $pesoTexto = "{0:N2} MB" -f $peso

    Write-Host ""
    Write-Host "====================================================" -ForegroundColor Green
    Write-Host "       COMPILACION FINALIZADA CORRECTAMENTE" -ForegroundColor Green
    Write-Host "====================================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "Entorno: $nombreEntorno" -ForegroundColor White
    Write-Host "Archivo: app-debug.apk" -ForegroundColor White
    Write-Host "Ubicacion: $apkDestino" -ForegroundColor Yellow
    Write-Host "Tamano: $pesoTexto" -ForegroundColor White
    Write-Host ""

}
catch {

    $huboError = $true

    Write-Host ""
    Write-Host "====================================================" -ForegroundColor Red
    Write-Host "          ERROR EN LA COMPILACION" -ForegroundColor Red
    Write-Host "====================================================" -ForegroundColor Red
    Write-Host ""
    Write-Host $_.Exception.Message -ForegroundColor Red
    Write-Host ""

    # Limpiar únicamente el archivo temporal.
    if (Test-Path $apkTemporal) {
        Remove-Item -LiteralPath $apkTemporal -Force
    }

    Write-Host "El APK anterior se conserva si la compilacion fallo antes del reemplazo." -ForegroundColor Yellow
}

Write-Host ""
Read-Host "Presiona ENTER para cerrar"

if ($huboError) {
    $global:LASTEXITCODE = 1
}
else {
    $global:LASTEXITCODE = 0
}