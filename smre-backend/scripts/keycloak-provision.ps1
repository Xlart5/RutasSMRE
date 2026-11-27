# ============================================================
# Aprovisionamiento idempotente de Keycloak para SMRE
#   Realm: smre
#   Clientes: smre-web (público, PKCE), smre-api (bearer-only)
#   Roles: monitor, admin
#   Usuarios: monitor / admin
# Ejecutar:  powershell -ExecutionPolicy Bypass -File scripts/keycloak-provision.ps1
# ============================================================
$ErrorActionPreference = 'Stop'

$KcBase    = if ($env:KEYCLOAK_URL) { $env:KEYCLOAK_URL } else { 'http://localhost:8080' }
$Realm     = if ($env:KEYCLOAK_REALM) { $env:KEYCLOAK_REALM } else { 'smre' }
$AdminUser = if ($env:KEYCLOAK_ADMIN) { $env:KEYCLOAK_ADMIN } else { 'admin' }
$AdminPass = if ($env:KEYCLOAK_ADMIN_PASSWORD) { $env:KEYCLOAK_ADMIN_PASSWORD } else { 'KeycloakAdmin2026!' }

# URL publica del panel web. Si se define, se registran tambien sus
# redirecciones en el cliente smre-web (necesario en produccion).
#   $env:PUBLIC_WEB_URL = 'https://smre.tudominio.gob.bo'
$WebUrl = if ($env:PUBLIC_WEB_URL) { $env:PUBLIC_WEB_URL.Trim().TrimEnd('/') } else { '' }

Write-Host "Keycloak: $KcBase  |  Realm: $Realm"

# --- Token de administrador (realm master) ---
$tokenBody = @{
  client_id  = 'admin-cli'
  username   = $AdminUser
  password   = $AdminPass
  grant_type = 'password'
}
$tokenResp = Invoke-RestMethod -Uri "$KcBase/realms/master/protocol/openid-connect/token" `
  -Method Post -Body $tokenBody -ContentType 'application/x-www-form-urlencoded'
$Headers = @{ Authorization = "Bearer $($tokenResp.access_token)" }

function Invoke-Kc {
  param(
    [Parameter(Mandatory = $true)][string]$Method,
    [Parameter(Mandatory = $true)][string]$Path,
    $Body,
    [switch]$AllowMissing
  )
  $uri = "$KcBase/admin$Path"
  try {
    if ($null -ne $Body) {
      # -InputObject conserva los arrays (la tubería los desarma)
      $json = ConvertTo-Json -InputObject $Body -Depth 12 -Compress
      return Invoke-RestMethod -Uri $uri -Method $Method -Headers $Headers `
        -Body $json -ContentType 'application/json'
    }
    return Invoke-RestMethod -Uri $uri -Method $Method -Headers $Headers
  } catch {
    $resp = $_.Exception.Response
    if ($resp -and [int]$resp.StatusCode -eq 404 -and $AllowMissing) { return $null }
    throw
  }
}

# --- Realm ---
$existingRealm = Invoke-Kc -Method Get -Path "/realms/$Realm" -AllowMissing
if (-not $existingRealm) {
  Invoke-Kc -Method Post -Path '/realms' -Body @{
    realm                  = $Realm
    enabled                = $true
    displayName            = 'SMRE - TED Cochabamba'
    sslRequired            = 'none'
    registrationAllowed    = $false
    loginWithEmailAllowed  = $true
    duplicateEmailsAllowed = $false
    resetPasswordAllowed   = $false
    editUsernameAllowed    = $false
    accessTokenLifespan    = 1800
    ssoSessionIdleTimeout  = 28800
    ssoSessionMaxLifespan  = 43200
  } | Out-Null
  Write-Host "[+] Realm '$Realm' creado"
} else {
  Write-Host "[=] Realm '$Realm' ya existe"
}

function Set-KcProp {
  param($Objeto, [string]$Nombre, $Valor)
  if ($Objeto.PSObject.Properties.Name -contains $Nombre) { $Objeto.$Nombre = $Valor }
  else { $Objeto | Add-Member -NotePropertyName $Nombre -NotePropertyValue $Valor -Force }
}

function Ensure-Client {
  param([string]$ClientId, [hashtable]$Representation)
  $res = Invoke-Kc -Method Get -Path "/realms/$Realm/clients?clientId=$ClientId"

  # Keycloak devuelve un arreglo; segun como lo envuelva PowerShell puede
  # llegar anidado. Se aplana para quedarse con los objetos cliente reales.
  $lista = @()
  foreach ($item in @($res)) {
    if ($null -eq $item) { continue }
    if ($item -is [System.Array]) { $lista += @($item) } else { $lista += $item }
  }

  if ($lista.Count -eq 0) {
    Invoke-Kc -Method Post -Path "/realms/$Realm/clients" -Body $Representation | Out-Null
    Write-Host "[+] Cliente '$ClientId' creado"
    return
  }

  # El cliente ya existe: se fusionan SOLO los campos indicados (por ejemplo
  # redirectUris al cambiar de localhost a un dominio publico). Se envia la
  # representacion completa porque Keycloak reemplaza el objeto entero.
  $actual = @($lista)[0]
  if ($actual -is [System.Array]) { $actual = $actual[0] }
  $cambio = $false

  foreach ($clave in $Representation.Keys) {
    $nuevo = $Representation[$clave]
    if ($nuevo -is [array]) {
      $viejo = @($actual.$clave)
      if ((($viejo | Sort-Object) -join '|') -ne ((@($nuevo) | Sort-Object) -join '|')) {
        Set-KcProp $actual $clave $nuevo
        $cambio = $true
      }
    }
    elseif ($nuevo -is [hashtable]) {
      $fusion = @{}
      if ($actual.$clave) {
        $actual.$clave.PSObject.Properties | ForEach-Object { $fusion[$_.Name] = $_.Value }
      }
      $distinto = $false
      foreach ($k in $nuevo.Keys) {
        if ($fusion[$k] -ne $nuevo[$k]) { $distinto = $true }
        $fusion[$k] = $nuevo[$k]
      }
      if ($distinto) {
        Set-KcProp $actual $clave $fusion
        $cambio = $true
      }
    }
    else {
      if ($actual.$clave -ne $nuevo) {
        Set-KcProp $actual $clave $nuevo
        $cambio = $true
      }
    }
  }

  if ($cambio) {
    Invoke-Kc -Method Put -Path "/realms/$Realm/clients/$($actual.id)" -Body $actual | Out-Null
    Write-Host "[+] Cliente '$ClientId' actualizado"
  } else {
    Write-Host "[=] Cliente '$ClientId' ya existe (sin cambios)"
  }
}

# Cliente público del panel web (Authorization Code + PKCE)
$RedirectUris = @('http://localhost:3001/*', 'http://localhost/*')
$WebOrigins   = @('http://localhost:3001', 'http://localhost')
$LogoutUris   = 'http://localhost:3001/*'
if ($WebUrl) {
  $RedirectUris += "$WebUrl/*"
  $WebOrigins   += $WebUrl
  $LogoutUris    = "$WebUrl/*"
  Write-Host "[i] Redireccion publica registrada: $WebUrl"
}

Ensure-Client -ClientId 'smre-web' -Representation @{
  clientId                  = 'smre-web'
  name                      = 'SMRE Panel Web'
  enabled                   = $true
  protocol                  = 'openid-connect'
  publicClient              = $true
  standardFlowEnabled       = $true
  directAccessGrantsEnabled = $true
  implicitFlowEnabled       = $false
  serviceAccountsEnabled    = $false
  redirectUris              = $RedirectUris
  webOrigins                = $WebOrigins
  attributes                = @{
    'pkce.code.challenge.method' = 'S256'
    'post.logout.redirect.uris'  = $LogoutUris
  }
}

# Cliente bearer-only para validar tokens en la API
Ensure-Client -ClientId 'smre-api' -Representation @{
  clientId               = 'smre-api'
  name                   = 'SMRE API'
  enabled                = $true
  protocol               = 'openid-connect'
  bearerOnly             = $true
  publicClient           = $false
  standardFlowEnabled    = $false
  directAccessGrantsEnabled = $false
  serviceAccountsEnabled = $false
}

# Cliente público de la app móvil del chofer (password + refresh grant)
Ensure-Client -ClientId 'smre-mobile' -Representation @{
  clientId                  = 'smre-mobile'
  name                      = 'SMRE App Chofer'
  enabled                   = $true
  protocol                  = 'openid-connect'
  publicClient              = $true
  standardFlowEnabled       = $false
  directAccessGrantsEnabled = $true
  implicitFlowEnabled       = $false
  serviceAccountsEnabled    = $false
}

# --- Mapper de audiencia: incluir smre-api en los tokens de web y móvil ---
foreach ($clientId in @('smre-web', 'smre-mobile')) {
  $client = @(Invoke-Kc -Method Get -Path "/realms/$Realm/clients?clientId=$clientId" | Where-Object { $_ }) |
    Select-Object -First 1
  if (-not $client) { continue }

  $mappers = @(Invoke-Kc -Method Get -Path "/realms/$Realm/clients/$($client.id)/protocol-mappers/models")
  if (-not ($mappers | Where-Object { $_.name -eq 'audience-smre-api' })) {
    Invoke-Kc -Method Post -Path "/realms/$Realm/clients/$($client.id)/protocol-mappers/models" -Body @{
      name           = 'audience-smre-api'
      protocol       = 'openid-connect'
      protocolMapper = 'oidc-audience-mapper'
      config         = @{
        'included.custom.audience' = 'smre-api'
        'access.token.claim'       = 'true'
        'id.token.claim'           = 'false'
      }
    } | Out-Null
    Write-Host "[+] Mapper de audiencia creado en '$clientId'"
  } else {
    Write-Host "[=] Mapper de audiencia ya existe en '$clientId'"
  }
}

# --- Roles de realm ---
foreach ($role in @('monitor', 'admin')) {
  $exists = Invoke-Kc -Method Get -Path "/realms/$Realm/roles/$role" -AllowMissing
  if (-not $exists) {
    Invoke-Kc -Method Post -Path "/realms/$Realm/roles" -Body @{ name = $role } | Out-Null
    Write-Host "[+] Rol '$role' creado"
  } else {
    Write-Host "[=] Rol '$role' ya existe"
  }
}

function Ensure-User {
  param([string]$Username, [string]$Password, [string]$Role)
  $found = @(Invoke-Kc -Method Get -Path "/realms/$Realm/users?username=$Username&exact=true" | Where-Object { $_ })
  $user = $found | Select-Object -First 1
  if (-not $user) {
    Invoke-Kc -Method Post -Path "/realms/$Realm/users" -Body @{
      username      = $Username
      enabled       = $true
      emailVerified = $true
      email         = "$Username@smre.gob.bo"
      firstName     = $Username
      lastName      = 'SMRE'
      credentials   = @(@{ type = 'password'; value = $Password; temporary = $false })
    } | Out-Null
    $user = @(Invoke-Kc -Method Get -Path "/realms/$Realm/users?username=$Username&exact=true")[0]
    Write-Host "[+] Usuario '$Username' creado"
  } else {
    Write-Host "[=] Usuario '$Username' ya existe"
  }

  $roleRep = Invoke-Kc -Method Get -Path "/realms/$Realm/roles/$Role"
  $current = @(Invoke-Kc -Method Get -Path "/realms/$Realm/users/$($user.id)/role-mappings/realm")
  if (-not ($current | Where-Object { $_.name -eq $Role })) {
    Invoke-Kc -Method Post -Path "/realms/$Realm/users/$($user.id)/role-mappings/realm" -Body @($roleRep) | Out-Null
    Write-Host "[+] Rol '$Role' asignado a '$Username'"
  } else {
    Write-Host "[=] '$Username' ya tiene el rol '$Role'"
  }
}

Ensure-User -Username 'monitor' -Password 'Monitor2026!' -Role 'monitor'
Ensure-User -Username 'admin'   -Password 'Admin2026!'   -Role 'admin'

# --- Verificación: emitir token con password grant ---
Write-Host ''
Write-Host '--- Verificación de emisión de token ---'
$verifyBody = @{
  client_id  = 'smre-web'
  username   = 'monitor'
  password   = 'Monitor2026!'
  grant_type = 'password'
}
$tok = Invoke-RestMethod -Uri "$KcBase/realms/$Realm/protocol/openid-connect/token" `
  -Method Post -Body $verifyBody -ContentType 'application/x-www-form-urlencoded'

$payload = $tok.access_token.Split('.')[1].Replace('-', '+').Replace('_', '/')
switch ($payload.Length % 4) {
  2 { $payload += '==' }
  3 { $payload += '=' }
}
$claims = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($payload)) | ConvertFrom-Json

Write-Host ("Usuario : " + $claims.preferred_username)
Write-Host ("Roles   : " + ($claims.realm_access.roles -join ', '))
Write-Host ("Audiencia: " + ($claims.aud -join ', '))
Write-Host ''
Write-Host 'Aprovisionamiento Keycloak completado.'
