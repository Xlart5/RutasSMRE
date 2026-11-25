# Opcional: fijar la IP de la PC para que el celular siempre use la misma URL.
# EJECUTAR COMO ADMINISTRADOR. Valores detectados en esta máquina:
#   IP 192.168.1.11 / 24, gateway 192.168.1.1, DNS 8.8.8.8 / 1.1.1.1
# Si su router usa otra red, cambie los valores antes de ejecutar.
# Mejor opción: reservar esta IP por MAC en el router (MAC Wi-Fi: 88-D8-2E-E8-C6-5F).
$ErrorActionPreference = "Stop"
$adapter = 'Wi-Fi'
$ip      = '192.168.1.11'
$prefix  = 24
$gateway = '192.168.1.1'
$dns     = @('8.8.8.8', '1.1.1.1')

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
    ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Ejecute PowerShell como Administrador."
}

New-NetIPAddress -InterfaceAlias $adapter -IPAddress $ip -PrefixLength $prefix `
    -DefaultGateway $gateway -ErrorAction SilentlyContinue | Out-Null
Set-DnsClientServerAddress -InterfaceAlias $adapter -ServerAddresses $dns | Out-Null

"IP fija configurada: $ip (gateway $gateway)"
"URL para el celular: http://$ip`:3000"
"Después ejecute scripts\actualizar-ip.ps1 para actualizar el panel web."
