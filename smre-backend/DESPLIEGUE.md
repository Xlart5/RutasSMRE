# Despliegue permanente del SMRE

Esta guía deja el sistema con una **URL fija y HTTPS real**, sin túneles temporales
y sin depender de la PC de desarrollo.

> **Por qué no Firebase Hosting:** Firebase Hosting solo entrega archivos
> estáticos. El SMRE necesita ejecutar la API NestJS, PostgreSQL + PostGIS,
> Redis, Keycloak y Grafana. Firebase no puede correr ninguno de esos servicios,
> y reemplazarlos por Firestore + Firebase Auth obligaría a reescribir el backend
> y perder las consultas geoespaciales de la geocerca de 300 m y el OIDC de
> Keycloak, que son parte central del diseño documentado en el informe.

---

## 1. Qué se necesita

| Requisito | Mínimo | Recomendado |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU |
| RAM | 4 GB | 8 GB |
| Disco | 30 GB | 60 GB |
| Sistema | Linux con Docker | Ubuntu 22.04 / 24.04 |
| Red | IP pública fija, puertos **80** y **443** abiertos | + dominio propio |

### Dónde alojarlo

| Opción | Costo | Notas |
|---|---|---|
| **Servidores del TED** | Gratis | Es lo que el Capítulo V del informe declara. Pedir IP pública o subdominio y acceso SSH. |
| **Oracle Cloud Always Free** | Gratis | 4 CPU ARM + 24 GB RAM. Requiere tarjeta solo para verificar identidad, no cobra. |
| **Hetzner / Contabo** | ~5 USD/mes | Aprovisionamiento en minutos, sin restricciones de capacidad. |

> El sistema se construyó para ARM y x86: las imágenes oficiales
> (`postgis`, `redis`, `keycloak`, `grafana`, `caddy`, `node`) existen para ambas
> arquitecturas, así que Oracle Cloud ARM funciona sin cambios.

---

## 2. Nombres públicos necesarios

El sistema usa **cuatro subdominios**, cada uno con su propio certificado TLS
automático. Todos deben apuntar a la IP del servidor.

| Subdominio | Servicio |
|---|---|
| `smre.tudominio.gob.bo` | Panel web |
| `api.smre.tudominio.gob.bo` | API (la usan las apps móviles) |
| `auth.smre.tudominio.gob.bo` | Keycloak (login del panel) |
| `grafana.smre.tudominio.gob.bo` | Grafana |

En el DNS del dominio, cree **4 registros A** con la IP pública del servidor.

### Si no tiene dominio

Use **sslip.io**, que resuelve cualquier IP sin configurar nada. Para la IP
`203.0.113.7` los nombres serían:

```
203-0-113-7.sslip.io
api.203-0-113-7.sslip.io
auth.203-0-113-7.sslip.io
grafana.203-0-113-7.sslip.io
```

El script de preparación los genera solo con `-Ip 203.0.113.7`, o detecta la IP
automáticamente con `-IpAuto`.

> **Ojo:** sslip.io solo funciona si la máquina tiene una **IP pública real** y
> los puertos 80/443 llegan a ella. Detrás de un router, de un NAT o de un CGNAT
> (el caso de un laptop doméstico y del servidor del TED) **no conecta**.
> En ese caso use el **modo B de la sección 6** (túnel de Cloudflare), que no
> necesita IP pública ni dominio comprado para el `sslip.io`.

---

## 3. Preparar el servidor

```bash
# Ubuntu / Debian
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl

# Docker + Compose
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
newgrp docker

# Firewall (si usa ufw)
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

> En Oracle Cloud, además del firewall del sistema hay que abrir los puertos
> 80 y 443 en la **Security List** de la VCN.

---

## 4. Traer el proyecto

```bash
sudo mkdir -p /opt/smre && sudo chown $USER:$USER /opt/smre
git clone https://github.com/Xlart5/RutasSMRE.git /opt/smre
cd /opt/smre/smre-backend
```

---

## 5. Generar la configuración

Desde su PC (Windows), en la carpeta `smre-backend`:

```powershell
.\scripts\preparar-produccion.ps1 -Dominio smre.tudominio.gob.bo -AcmeEmail admin@tudominio.gob.bo
```

o, sin dominio:

```powershell
.\scripts\preparar-produccion.ps1 -Ip 203.0.113.7 -AcmeEmail admin@tudominio.gob.bo
```

El script crea `.env.prod` con hosts, URLs públicas y contraseñas aleatorias.
Cópielo al servidor:

```bash
scp .env.prod usuario@servidor:/opt/smre/smre-backend/.env.prod
chmod 600 .env.prod
```

> `.env.prod` contiene todas las contraseñas. Nunca se sube a Git.

---

## 6. Levantar el sistema

Hay **dos modos** de publicación. Elija según la red donde esté la máquina.

### Modo A — el servidor tiene IP pública

Requiere que los puertos 80 y 443 lleguen realmente a la máquina. Caddy pide
los certificados TLS solo.

```bash
cd /opt/smre/smre-backend
docker compose -f docker-compose.prod.yml --env-file .env.prod --profile publico up -d --build
```

### Modo B — red interna, NAT o laptop (recomendado para el TED y para tu laptop)

No abre puertos, no necesita IP pública y **la URL no cambia nunca**, aunque
cambie la IP o se reinicie la máquina. `cloudflared` abre una conexión saliente
hacia Cloudflare, y Cloudflare termina el TLS y reenvía al servicio interno.

**Requisito:** un dominio agregado a una cuenta gratuita de Cloudflare.

1. Entre a <https://one.dash.cloudflare.com> → **Networking → Tunnels** →
   *Create a tunnel* → tipo **Cloudflared** → nombre `smre`.
2. Copie el **token** que muestra la pantalla.

   > La interfaz de Cloudflare cambia con frecuencia y el token es largo: si se
   > copia a mano o se transcribe, se corrompe y el túnel responde
   > `Invalid tunnel secret`. Use siempre el botón **Copy** y guárdelo con
   > `scripts/pegar-token.ps1`, que lo valida antes de escribirlo.

3. Publique las cuatro rutas. En la interfaz actual de Cloudflare ya **no**
   existe la pestaña *Public Hostname*: ahora es **túnel → pestaña Routes →
   Add route → Published application**.

   | Subdomain | Domain | Path | Service URL |
   |---|---|---|---|
   | *(vacío)* | `tudominio.gob.bo` | *(vacío)* | `http://web:3001` |
   | `api` | `tudominio.gob.bo` | *(vacío)* | `http://api:3000` |
   | `auth` | `tudominio.gob.bo` | *(vacío)* | `http://keycloak:8080` |
   | `grafana` | `tudominio.gob.bo` | *(vacío)* | `http://grafana:3000` |

   La URL de servicio debe llevar **`http://`** delante (la interfaz nueva lo
   exige) y el puerto es el interno del contenedor. El HTTPS lo pone Cloudflare
   en el borde.

4. Guarde el token en `.env.prod` con el validador:

   ```powershell
   .\scripts\pegar-token.ps1
   ```

   Lo pide por consola, comprueba que el token esté completo y reinicia el
   contenedor del túnel. Si prefiere hacerlo a mano:

   ```bash
   CLOUDFLARE_TUNNEL_TOKEN=eyJhIjoi...
   ```

5. Levante el stack:

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod --profile tunel up -d --build
   ```

> Con este modo **no hace falta Caddy**, ni abrir puertos, ni IP pública.
> Tampoco existe el problema de "la IP cambió": la URL apunta al túnel, no a la IP.

### Verificar en cualquiera de los dos modos

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
curl https://api.smre.tudominio.gob.bo/health
```

Debe responder `{"status":"ok","service":"smre-api",...}`.

> En modo A, si el certificado no aparece, revise que los puertos 80 y 443 estén
> accesibles desde internet. En modo B, revise que el túnel figure como
> *Healthy* en el panel de Cloudflare.

---

## 7. Configurar Keycloak (una sola vez)

Keycloak arranca vacío. El repositorio incluye un script idempotente que crea el
realm `smre`, los clientes `smre-web` / `smre-api` / `smre-mobile`, los roles
`admin`, `monitor`, `chofer` y `cdl`, y los usuarios de prueba.

Ejecútelo **desde su PC Windows**, apuntando al Keycloak público:

```powershell
cd smre-backend
$env:KEYCLOAK_URL           = "https://auth.smre.tudominio.gob.bo"
$env:KEYCLOAK_ADMIN_PASSWORD = "<la misma de .env.prod>"
$env:PUBLIC_WEB_URL          = "https://smre.tudominio.gob.bo"
powershell -ExecutionPolicy Bypass -File scripts\keycloak-provision.ps1
```

`PUBLIC_WEB_URL` es la clave para producción: registra
`https://smre.tudominio.gob.bo/*` como URI de redirección del cliente
`smre-web`. Sin eso, el login del panel falla con *Invalid parameter: redirect_uri*.

Usuarios que crea el script:

| Usuario | Contraseña | Rol |
|---|---|---|
| `admin` | `Admin2026!` | `admin` |
| `monitor` | `Monitor2026!` | `monitor` |

> Cambie esas contraseñas desde la consola de Keycloak antes de entregar el sistema.

### Si el servidor no tiene PowerShell

Instálelo con `sudo snap install powershell --classic`, o cree el realm a mano
en `https://auth.smre.tudominio.gob.bo` (usuario `admin`):

1. **Realm** → *Create realm* → nombre `smre`
2. **Realm roles** → crear `admin`, `monitor`, `chofer`, `cdl`
3. **Clients** → *Create client* `smre-web`, tipo OpenID Connect, client
   authentication **Off**, redirect URI `https://smre.tudominio.gob.bo/callback`,
   web origin `https://smre.tudominio.gob.bo`, PKCE `S256`
4. **Clients** → crear `smre-api` con *Client authentication* **On**
5. **Client scopes** → agregar `smre-api` a los scopes de `smre-web`
6. **Users** → crear `admin`, asignarle el rol `admin`

---

## 8. Apuntar las apps móviles a la URL nueva

La URL de la API está en `API_BASE_URL` de cada proyecto:

```
smre-chofer-kotlin/app/build.gradle.kts
smre-cdl-kotlin/app/build.gradle.kts
```

Debe quedar:

```kotlin
buildConfigField("String", "API_BASE_URL", "\"https://api.smre.tudominio.gob.bo\"")
```

Luego recompilar e instalar:

```powershell
$env:JAVA_HOME="C:\Users\rosme\.jdks\jbr-21.0.11"
cd smre-chofer-kotlin
.\gradlew.bat :app:assembleDebug --no-daemon --console=plain

cd ..\smre-cdl-kotlin
.\gradlew.bat :app:assembleDebug --no-daemon --console=plain
```

También actualice `MOBILE_API_URL` en el `.env.prod` del servidor para que la
web muestre la dirección correcta en *Conexión móvil*.

> Las apps permiten cambiar el servidor desde *Perfil → Servidor del TED*, así que
> una APK ya instalada puede apuntar a la URL nueva sin reinstalarse.

---

## 9. Migrar los datos que ya tiene

Si quiere conservar dispositivos, maletas, escaneos y puntos GPS de las pruebas:

```bash
# En la PC actual (con los contenedores de desarrollo encendidos)
docker exec smre-postgres pg_dump -U smre_admin -d smre_db -Fc -f /tmp/smre.dump
docker cp smre-postgres:/tmp/smre.dump ./smre.dump
scp smre.dump usuario@servidor:/opt/smre/
```

```bash
# En el servidor, con la pila ya levantada
docker cp /opt/smre/smre.dump smre-postgres:/tmp/smre.dump
docker exec smre-postgres pg_restore -U smre_admin -d smre_db --clean --if-exists /tmp/smre.dump
docker compose -f docker-compose.prod.yml --env-file .env.prod restart api
```

> Si prefiere empezar limpio, no ejecute este paso: la base se crea vacía con
> los catálogos (recintos, rutas, roles) ya cargados.

---

## 10. Operación diaria

| Tarea | Comando |
|---|---|
| Ver estado | `docker compose -f docker-compose.prod.yml ps` |
| Ver registros | `docker compose -f docker-compose.prod.yml logs -f api` |
| Reiniciar un servicio | `docker compose -f docker-compose.prod.yml restart api` |
| Actualizar el código | `git pull && docker compose -f docker-compose.prod.yml up -d --build` |
| Detener todo | `docker compose -f docker-compose.prod.yml down` |

### Respaldo de la base

```bash
docker exec smre-postgres pg_dump -U smre_admin -d smre_db -Fc -f /tmp/respaldo.dump
docker cp smre-postgres:/tmp/respaldo.dump ./respaldo-$(date +%F).dump
```

Programe ese comando a diario con `cron` y copie los archivos fuera del servidor.

---

## 11. Problemas comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| Caddy no obtiene certificado | Puertos 80/443 cerrados o DNS mal apuntado | Verifique `curl -I http://api.su-dominio` y la Security List |
| El panel carga pero no trae datos | `NEXT_PUBLIC_API_URL` quedó mal | Revise el `.env.prod` y reconstruya: `up -d --build web` |
| Error `CORS` en el navegador | El panel apunta a otro host que el de la API | Deben coincidir `NEXT_PUBLIC_API_URL` y `API_HOST` |
| Login rebota a Keycloak | Redirect URI no registrada | Agregue `https://<web>/callback` en el cliente `smre-web` |
| La app dice "sin conexión" | `API_BASE_URL` vieja o URL caída | Verifique `https://api.<dominio>/health` |
| `compose` se detiene por variable faltante | Falta una clave en `.env.prod` | El mensaje indica cuál |

---

## 12. Checklist de puesta en marcha

**Comunes**

- [ ] Docker instalado y funcionando
- [ ] `.env.prod` generado y copiado (permisos 600)
- [ ] Stack levantado sin errores
- [ ] `/health` responde por HTTPS
- [ ] Realm `smre`, clientes `smre-web` / `smre-api`, roles y usuario `admin` creados
- [ ] Login del panel funciona
- [ ] APKs recompiladas con `API_BASE_URL` nueva
- [ ] App del responsable registra y sincroniza con datos móviles
- [ ] App del CDL ingresa con su credencial y despacha
- [ ] Respaldo de base programado

**Solo modo A (IP pública)**

- [ ] Puertos 80 y 443 abiertos (sistema + nube)
- [ ] 4 nombres DNS apuntando al servidor
- [ ] Perfil `publico` activo

**Solo modo B (túnel)**

- [ ] Dominio agregado a Cloudflare con nameservers activos
- [ ] Túnel creado y en estado *Healthy*
- [ ] 4 rutas publicadas (`http://web:3001`, `http://api:3000`, `http://keycloak:8080`, `http://grafana:3000`)
- [ ] `CLOUDFLARE_TUNNEL_TOKEN` en `.env.prod` (validado con `pegar-token.ps1`)
- [ ] Perfil `tunel` activo

---

## 13. Trabajar en el laptop antes de ir al TED

Mientras el sistema se desarrolla en tu laptop y todavía no está en el servidor
del Tribunal, el modo B es el adecuado: el laptop queda accesible desde la calle
por HTTPS, con datos móviles, sin abrir puertos en el router.

1. Compra o consigue un dominio (≈ 12 USD/año) y agrégalo a Cloudflare.
2. Crea el túnel una sola vez y guarda el token en `.env.prod`.
3. Levanta con `--profile tunel`.

El día de la mudanza al servidor del TED:

```bash
# En el servidor del TED
git clone https://github.com/Xlart5/RutasSMRE.git /opt/smre
cp /ruta/al/.env.prod /opt/smre/smre-backend/.env.prod
cd /opt/smre/smre-backend
docker compose -f docker-compose.prod.yml --env-file .env.prod --profile tunel up -d --build
```

El túnel se reconecta solo desde el servidor nuevo y **la URL no cambia**.
Solo hay que detener el contenedor `smre-cloudflared` en el laptop para que no
queden dos máquinas compitiendo por el mismo túnel.

> Si más adelante el TED habilita una IP pública, cambie `--profile tunel` por
> `--profile publico` y listo: el resto de la configuración es la misma.
