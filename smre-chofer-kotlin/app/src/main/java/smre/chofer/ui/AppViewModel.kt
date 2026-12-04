package smre.chofer.ui

import android.Manifest
import android.app.Application
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import smre.chofer.BuildConfig
import smre.chofer.data.AlertaLocal
import smre.chofer.data.Catalogos
import smre.chofer.data.CondicionRecinto
import smre.chofer.data.MiRecinto
import smre.chofer.data.MiViaje
import smre.chofer.data.MaletaViaje
import smre.chofer.data.ParadaViaje
import smre.chofer.data.RecintoAsignado
import smre.chofer.data.Lugar
import smre.chofer.data.Punto
import smre.chofer.data.Registro
import smre.chofer.data.RutaRecinto
import smre.chofer.data.RutaZona
import smre.chofer.data.Stats
import smre.chofer.data.texto
import smre.chofer.data.prefs.RegistroStore
import smre.chofer.data.repo.RegistroResultado
import smre.chofer.data.repo.SmreRepository
import smre.chofer.data.repo.TokenResult
import smre.chofer.di.ServiceLocator
import smre.chofer.location.LocationUtils
import smre.chofer.security.DeviceIdentity
import smre.chofer.service.TrackingService
import smre.chofer.sync.SyncScheduler
import java.io.File

/** Radio de geocerca del SMRE, alineado con el servidor (metros). */
private const val RADIO_GEOCERCA_M = 300.0

data class RegistroUiState(
    val guardando: Boolean = false,
    val error: String? = null,
)

data class VerificacionUiState(
    val cargando: Boolean = false,
    val enviando: Boolean = false,
    val datos: MiRecinto? = null,
    val error: String? = null,
    val resultado: String? = null,
)

data class ViajeUiState(
    val cargando: Boolean = false,
    val trabajando: Boolean = false,
    val datos: MiViaje? = null,
    val error: String? = null,
    val aviso: String? = null,
)

data class MaletaUiState(
    val cargando: Boolean = false,
    val registrando: Boolean = false,
    val validacion: JSONObject? = null,
    val error: String? = null,
    val aviso: String? = null,
    /** Catálogo del servidor: CDL y recintos de la circunscripción. */
    val cdls: List<Lugar> = emptyList(),
    val recintos: List<Lugar> = emptyList(),
    val cargandoLugares: Boolean = false,
    val cdlId: Long? = null,
    val recintoCodigo: String? = null,
)

class AppViewModel(app: Application) : AndroidViewModel(app) {

    private val ctx = app.applicationContext
    private val store: RegistroStore = ServiceLocator.store
    private val repo: SmreRepository = ServiceLocator.repo
    private val api = ServiceLocator.api

    val registro: StateFlow<Registro?> = store.registro.stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        null,
    )
    val servidor: StateFlow<String> = store.servidor.stateIn(
        viewModelScope,
        SharingStarted.Eagerly,
        BuildConfig.API_BASE_URL,
    )

    val tracking = TrackingService.state
    val dispositivo = MutableStateFlow<DeviceIdentity.Info?>(null)
    val cargando = MutableStateFlow(true)
    val bloqueo = MutableStateFlow<String?>(null)
    val stats = MutableStateFlow(Stats())
    val alertas = MutableStateFlow<List<AlertaLocal>>(emptyList())
    val puntos = MutableStateFlow<List<Punto>>(emptyList())
    val registroUi = MutableStateFlow(RegistroUiState())
    val maletaUi = MutableStateFlow(MaletaUiState())
    val verificacionUi = MutableStateFlow(VerificacionUiState())
    val viajeUi = MutableStateFlow(ViajeUiState())
    val rutaRecinto = MutableStateFlow<RutaRecinto?>(null)
    val rutaZona = MutableStateFlow<RutaZona?>(null)
    /** Recinto detectado automáticamente dentro de la geocerca de 300 m. */
    val recintoCercano = MutableStateFlow<Lugar?>(null)
    private var ultimoAvisoRecinto: String? = null
    val rutaZonaError = MutableStateFlow<String?>(null)
    val cargandoRutaZona = MutableStateFlow(false)
    val sincronizando = MutableStateFlow(false)
    val archivoExportado = MutableStateFlow<File?>(null)
    val servidorUrl = MutableStateFlow(BuildConfig.API_BASE_URL)
    val mensajes = MutableSharedFlow<String>(extraBufferCapacity = 16)

    private var iniciado = false

    fun iniciar() {
        if (iniciado) return
        iniciado = true
        viewModelScope.launch {
            val info = DeviceIdentity.leer(ctx)
            dispositivo.value = info
            servidorUrl.value = store.servidorActual()

            val reg = store.registroActual()
            if (reg != null && reg.fingerprint.isNotBlank() && reg.fingerprint != info.fingerprint) {
                bloqueo.value =
                    "Este registro pertenece a otro teléfono. Por seguridad, el IMEI solo puede usarse una vez y en el dispositivo original. Comuníquese con el TED Cochabamba."
                cargando.value = false
                return@launch
            }

            if (reg != null) {
                // El token se refresca en segundo plano: la app debe abrir de
                // inmediato con los datos locales aunque no haya red.
                viewModelScope.launch {
                    when (val t = repo.asegurarToken(reg)) {
                        is TokenResult.Bloqueado -> bloqueo.value = t.mensaje
                        else -> Unit
                    }
                }
            }

            cargarDatos()
            if (reg != null && maletaUi.value.recintos.isEmpty()) cargarLugares()
            cargando.value = false

            viewModelScope.launch {
                while (isActive) {
                    delay(5_000)
                    if (bloqueo.value == null && !cargando.value) {
                        cargarDatos()
                        revisarGeocercaRecinto()
                    }
                }
            }
        }
    }

    private suspend fun cargarDatos() {
        stats.value = repo.stats()
        alertas.value = repo.alertas()
        puntos.value = repo.ultimosPuntos(150).sortedBy { it.ts }
    }

    fun refrescarAhora() {
        viewModelScope.launch { cargarDatos() }
    }

    // ------------------------------------------------------------ registro

    fun registrar(
        nombres: String,
        apellidos: String,
        circunscripcion: Int,
        municipio: String,
        provincia: String,
        carnet: String,
        telefono: String,
        correo: String,
        domicilioDireccion: String,
        domicilioLat: Double?,
        domicilioLon: Double?,
    ) {
        if (registroUi.value.guardando) return
        val nom = "${nombres.trim()} ${apellidos.trim()}".trim()
        val ci = carnet.trim().uppercase()
        val cargo = Catalogos.CARGO_NOTARIO

        if (nombres.trim().length < 2 || nom.length < 3) {
            registroUi.value = RegistroUiState(error = "Escriba sus nombres y apellidos.")
            return
        }
        if (ci.length < 4) {
            registroUi.value = RegistroUiState(error = "Escriba el carnet de identidad.")
            return
        }
        if (domicilioLat == null || domicilioLon == null) {
            registroUi.value = RegistroUiState(error = "Marque la ubicación de su domicilio.")
            return
        }
        if (circunscripcion <= 0 || municipio.isBlank()) {
            registroUi.value = RegistroUiState(error = "Seleccione circunscripción y municipio.")
            return
        }

        // El identificador se toma del sistema, nunca del formulario: el chofer
        // no lo ve ni puede modificarlo.
        val info = dispositivo.value ?: DeviceIdentity.leer(ctx)
        val id = info.id
        if (!DeviceIdentity.identificadorValido(id)) {
            registroUi.value = RegistroUiState(
                error = "No se pudo leer el identificador único del dispositivo.",
            )
            return
        }

        registroUi.value = RegistroUiState(guardando = true)
        viewModelScope.launch {
            val reg = Registro(
                imei = id,
                imeiFuente = info.fuente,
                nombre = nom,
                cargo = cargo,
                circunscripcion = circunscripcion,
                municipio = municipio,
                provincia = provincia,
                carnet = ci,
                choferId = DeviceIdentity.choferId(id),
                fingerprint = info.fingerprint,
                creadoEn = System.currentTimeMillis(),
                nombres = nombres.trim(),
                apellidos = apellidos.trim(),
                telefono = telefono.trim(),
                correo = correo.trim(),
                domicilioDireccion = domicilioDireccion.trim(),
                domicilioLat = domicilioLat,
                domicilioLon = domicilioLon,
            )

            when (val r = repo.registrar(reg)) {
                RegistroResultado.Ok -> {
                    store.guardarRegistro(reg, servidorOk = true)
                    registroUi.value = RegistroUiState()
                    mensajes.tryEmit("Dispositivo registrado y validado con el TED.")
                    cargarDatos()
                    SyncScheduler.ahora(ctx)
                }
                is RegistroResultado.OkConAviso -> {
                    store.guardarRegistro(reg, servidorOk = true)
                    registroUi.value = RegistroUiState()
                    mensajes.tryEmit(r.aviso)
                    cargarDatos()
                    SyncScheduler.ahora(ctx)
                }
                is RegistroResultado.Offline -> {
                    store.guardarRegistro(reg, servidorOk = false)
                    registroUi.value = RegistroUiState()
                    mensajes.tryEmit(r.mensaje)
                    cargarDatos()
                    SyncScheduler.ahora(ctx)
                }
                is RegistroResultado.Bloqueado -> {
                    registroUi.value = RegistroUiState(error = r.mensaje)
                }
                is RegistroResultado.Error -> {
                    registroUi.value = RegistroUiState(error = r.mensaje)
                }
            }
        }
    }

    fun reintentarArranque() {
        bloqueo.value = null
        iniciado = false
        cargando.value = true
        iniciar()
    }

    // ------------------------------------------------------------- rastreo

    fun iniciarRastreo() {
        viewModelScope.launch {
            val reg = registro.value ?: store.registroActual()
            if (reg == null) {
                mensajes.tryEmit("Primero complete el registro del responsable.")
                return@launch
            }
            val fino = ContextCompat.checkSelfPermission(
                ctx,
                Manifest.permission.ACCESS_FINE_LOCATION,
            ) == PackageManager.PERMISSION_GRANTED
            val grueso = ContextCompat.checkSelfPermission(
                ctx,
                Manifest.permission.ACCESS_COARSE_LOCATION,
            ) == PackageManager.PERMISSION_GRANTED
            if (!fino && !grueso) {
                mensajes.tryEmit("Active el permiso de ubicación para rastrear.")
                return@launch
            }

            when (val t = repo.asegurarToken(reg)) {
                is TokenResult.Bloqueado -> {
                    bloqueo.value = t.mensaje
                    return@launch
                }
                else -> Unit
            }
            TrackingService.iniciar(ctx)
            mensajes.tryEmit("Rastreo iniciado. Puede apagar la pantalla.")
        }
    }

    fun detenerRastreo() {
        TrackingService.detener(ctx)
        mensajes.tryEmit("Rastreo detenido.")
    }

    fun sincronizar() {
        if (sincronizando.value) return
        viewModelScope.launch {
            sincronizando.value = true
            val reg = registro.value
            if (reg != null) {
                when (val t = repo.asegurarToken(reg, forzar = true)) {
                    is TokenResult.Bloqueado -> bloqueo.value = t.mensaje
                    else -> Unit
                }
            }
            val s = repo.sincronizarTodo()
            stats.value = s
            cargarDatos()
            mensajes.tryEmit(
                "Sincronización: ${s.enviados} enviados, ${s.pendientes} pendientes, " +
                    "${s.maletasPendientes} maletas en cola.",
            )
            sincronizando.value = false
        }
    }

    // -------------------------------------------------------------- alertas

    fun crearAlertaManual(tipo: String, mensaje: String) {
        viewModelScope.launch {
            var lat = tracking.value.ultima?.lat
            var lon = tracking.value.ultima?.lon
            if (lat == null || lon == null) {
                val loc = withTimeoutOrNull(6_000) { LocationUtils.actual(ctx) }
                lat = loc?.latitude
                lon = loc?.longitude
            }
            val texto = mensaje.trim().ifBlank {
                if (tipo == "SOS") "Emergencia reportada por el responsable del dispositivo."
                else "Observación reportada desde la app."
            }
            repo.crearAlerta(
                tipo = tipo,
                mensaje = texto,
                severidad = if (tipo == "SOS") "alta" else "media",
                lat = lat,
                lon = lon,
            )
            // Intento inmediato; si no hay red, la alerta queda en la cola y
            // se envía en la próxima sincronización.
            val subida = repo.enviarAlertasPendientes() > 0
            cargarDatos()
            mensajes.tryEmit(
                if (subida) "Alerta registrada y enviada al panel del TED."
                else "Alerta registrada en el dispositivo. Se enviará al recuperar conexión.",
            )
        }
    }

    fun marcarAlertaLeida(id: String) {
        viewModelScope.launch {
            repo.marcarAlertaLeida(id)
            cargarDatos()
        }
    }

    fun marcarTodasLeidas() {
        viewModelScope.launch {
            repo.marcarTodasAlertasLeidas()
            cargarDatos()
            mensajes.tryEmit("Alertas marcadas como leídas.")
        }
    }

    // -------------------------------------------------------------- maletas

    /** Catálogo de CDL y recintos de la circunscripción del responsable. */
    fun cargarLugares(forzar: Boolean = false) {
        if (maletaUi.value.cargandoLugares) return
        if (!forzar && maletaUi.value.cdls.isNotEmpty()) return
        val reg = registro.value
        maletaUi.value = maletaUi.value.copy(cargandoLugares = true)
        viewModelScope.launch {
            val actual = reg ?: store.registroActual()
            val cdls = api.listarCdls()
            val recintos = api.listarRecintos(actual?.circunscripcion)
            val pos = ubicacionActual()
            val cdlActual = maletaUi.value.cdlId
                ?: cdls.minByOrNull { cdl ->
                    val lat = cdl.latitud
                    val lon = cdl.longitud
                    if (pos != null && lat != null && lon != null) {
                        distanciaMetros(pos.first, pos.second, lat, lon)
                    } else {
                        Double.MAX_VALUE
                    }
                }?.id
            maletaUi.value = maletaUi.value.copy(
                cdls = cdls,
                recintos = recintos,
                cdlId = cdlActual,
                cargandoLugares = false,
                error = if (cdls.isEmpty() && recintos.isEmpty()) {
                    "No se pudo cargar el catálogo de lugares. Verifique la conexión e intente de nuevo."
                } else {
                    maletaUi.value.error
                },
            )
        }
    }

    fun seleccionarCdl(id: Long) {
        maletaUi.value = maletaUi.value.copy(cdlId = id, error = null)
    }

    fun seleccionarRecinto(codigo: String?) {
        maletaUi.value = maletaUi.value.copy(recintoCodigo = codigo, error = null)
        cargarRutaRecinto()
    }

    /**
     * Ruta al recinto electoral destino: el seleccionado en Maletas o, si no
     * hay, el más cercano de la circunscripción. Trae la traza por carretera
     * desde OSRM y guarda una línea recta como respaldo sin internet.
     */
    // ------------------------------------------------- verificación de recinto

    fun cargarMiRecinto() {
        viewModelScope.launch {
            verificacionUi.value = verificacionUi.value.copy(cargando = true, error = null)
            val r = conToken { api.miRecinto() }
            val j = r.json()
            verificacionUi.value = if (r.ok && j != null) {
                verificacionUi.value.copy(cargando = false, datos = leerMiRecinto(j))
            } else {
                verificacionUi.value.copy(cargando = false, error = r.mensaje())
            }
        }
    }

    fun enviarVerificacion(
        checklist: Map<String, Boolean>,
        cumple: Boolean,
        observaciones: String,
        fotos: List<File>,
    ) {
        val recinto = verificacionUi.value.datos?.recinto ?: return
        if (verificacionUi.value.enviando) return
        viewModelScope.launch {
            verificacionUi.value = verificacionUi.value.copy(enviando = true, error = null, resultado = null)
            // Posición fresca: la del rastreo puede ser de otro lugar.
            val pos = withTimeoutOrNull(8_000) { LocationUtils.actual(ctx) }
                ?.let { it.latitude to it.longitude }
                ?: ubicacionActual()
            if (pos == null) {
                verificacionUi.value = verificacionUi.value.copy(
                    enviando = false,
                    error = "No se pudo leer el GPS. Active la ubicación e intente de nuevo.",
                )
                return@launch
            }
            val json = JSONObject().apply { checklist.forEach { (k, v) -> put(k, v) } }.toString()
            val r = conToken {
                api.verificarRecinto(recinto.id, json, cumple, observaciones, pos.first, pos.second, fotos)
            }
            if (r.ok) {
                fotos.forEach { runCatching { it.delete() } }
                verificacionUi.value = verificacionUi.value.copy(
                    enviando = false,
                    resultado = r.json()?.optString("mensaje")?.takeIf { it.isNotBlank() }
                        ?: "Verificación registrada.",
                )
                cargarMiRecinto()
            } else {
                verificacionUi.value = verificacionUi.value.copy(
                    enviando = false,
                    error = if (r.code == 0) {
                        "No se pudo enviar (${r.mensaje()}). La verificación necesita internet: intente de nuevo."
                    } else {
                        r.mensaje()
                    },
                )
            }
        }
    }

    // ------------------------------------------------------ día del despliegue

    fun cargarMiViaje() {
        viewModelScope.launch {
            viajeUi.value = viajeUi.value.copy(cargando = true, error = null)
            val r = conToken { api.miViaje() }
            val j = r.json()
            viajeUi.value = if (r.ok && j != null) {
                viajeUi.value.copy(cargando = false, datos = leerMiViaje(j))
            } else {
                viajeUi.value.copy(cargando = false, error = r.mensaje())
            }
        }
    }

    /**
     * Escaneo en el CDL: el notario recibe la cantidad de maletas que le toca
     * (registrada → en custodia) y quedan a su cargo. El servidor rechaza una
     * maleta que ya recibió otro notario o una de más.
     */
    fun escanearMiMaleta(payload: String) {
        val limpio = payload.trim()
        if (limpio.isEmpty() || viajeUi.value.trabajando) return
        viewModelScope.launch {
            viajeUi.value = viajeUi.value.copy(trabajando = true, error = null, aviso = null)
            val pos = posicionFresca()
            if (pos == null) {
                viajeUi.value = viajeUi.value.copy(trabajando = false, error = "Active el GPS: el escaneo exige estar en el CDL.")
                return@launch
            }
            val v = conToken { api.validarQr(limpio, pos.first, pos.second) }
            val j = v.json()
            if (!v.ok || j == null) {
                viajeUi.value = viajeUi.value.copy(trabajando = false, error = v.mensaje())
                return@launch
            }
            val codigo = j.optString("codigo")
            val mensaje = j.optString("mensaje")
            when {
                j.optBoolean("esAjena") -> viajeUi.value = viajeUi.value.copy(trabajando = false, error = mensaje)
                !j.optBoolean("existe") ->
                    viajeUi.value = viajeUi.value.copy(trabajando = false, error = "La maleta $codigo aún no fue registrada en el CDL. Pida al operador que la registre.")
                j.optString("siguienteEvento") != "salida_cdl" ->
                    viajeUi.value = viajeUi.value.copy(trabajando = false, aviso = "La maleta $codigo ya está escaneada (${j.optString("estadoEtiqueta")}).")
                !j.optBoolean("puedeAvanzar") -> viajeUi.value = viajeUi.value.copy(trabajando = false, error = mensaje)
                else -> {
                    val r = conToken {
                        api.registrarEventoMaleta(codigo, "salida_cdl", pos.first, pos.second, null, null, null)
                    }
                    viajeUi.value = if (r.ok) {
                        viajeUi.value.copy(trabajando = false, aviso = "Maleta $codigo recibida.")
                    } else {
                        viajeUi.value.copy(trabajando = false, error = r.mensaje())
                    }
                }
            }
            cargarMiViaje()
        }
    }

    /** Inicia el recorrido en el servidor y, si lo acepta, enciende el GPS. */
    fun iniciarViaje() {
        if (viajeUi.value.trabajando) return
        viewModelScope.launch {
            viajeUi.value = viajeUi.value.copy(trabajando = true, error = null, aviso = null)
            val pos = posicionFresca()
            if (pos == null) {
                viajeUi.value = viajeUi.value.copy(trabajando = false, error = "Active el GPS para iniciar el recorrido.")
                return@launch
            }
            val r = conToken { api.iniciarViaje(pos.first, pos.second) }
            val j = r.json()
            if (r.ok && j != null) {
                viajeUi.value = viajeUi.value.copy(trabajando = false, datos = leerMiViaje(j), aviso = "Recorrido iniciado. Buen viaje.")
                iniciarRastreo()
            } else {
                viajeUi.value = viajeUi.value.copy(trabajando = false, error = r.mensaje())
            }
        }
    }

    private suspend fun posicionFresca(): Pair<Double, Double>? =
        withTimeoutOrNull(8_000) { LocationUtils.actual(ctx) }?.let { it.latitude to it.longitude }
            ?: ubicacionActual()

    private fun leerMiViaje(j: JSONObject): MiViaje {
        val n = j.optJSONObject("notario")
        val ruta = j.optJSONObject("ruta")
        val v = ruta?.optJSONObject("vehiculo")
        val texto = { o: JSONObject?, k: String -> o?.optString(k)?.takeIf { it.isNotBlank() && it != "null" } }
        val paradas = ruta?.optJSONArray("paradas")
        val maletas = j.optJSONArray("maletas")
        return MiViaje(
            notario = texto(n, "nombre").orEmpty(),
            recinto = texto(n, "recinto"),
            placa = texto(v, "placa"),
            vehiculo = texto(v, "descripcion"),
            color = texto(v, "color"),
            chofer = texto(v, "chofer"),
            telefonoChofer = texto(v, "telefono"),
            cdl = texto(ruta?.optJSONObject("cdl"), "nombre"),
            salidaProgramada = texto(ruta, "salidaProgramada"),
            rutaEstado = texto(ruta, "estado"),
            paradas = (0 until (paradas?.length() ?: 0)).map { i ->
                val p = paradas!!.getJSONObject(i)
                ParadaViaje(
                    orden = p.optInt("orden"),
                    recinto = p.optString("recinto"),
                    municipio = texto(p, "municipio"),
                    esMia = p.optBoolean("esMiParada"),
                    etaMinutos = if (p.isNull("etaMinutos")) null else p.optInt("etaMinutos"),
                    notarios = if (p.isNull("notarios")) null else p.optInt("notarios"),
                )
            },
            maletas = (0 until (maletas?.length() ?: 0)).map { i ->
                val m = maletas!!.getJSONObject(i)
                MaletaViaje(m.optInt("mesa"), texto(m, "codigo"), texto(m, "estado"))
            },
            puedeIniciar = j.optBoolean("puedeIniciar"),
            motivo = texto(j, "motivo"),
            iniciado = texto(n, "viajeIniciadoEn") != null,
        )
    }

    /** Ejecuta la llamada y, ante un 401, renueva el token y reintenta una vez. */
    private suspend fun conToken(llamada: suspend () -> smre.chofer.data.remote.Respuesta): smre.chofer.data.remote.Respuesta {
        val r = llamada()
        if (r.code != 401) return r
        val reg = registro.value ?: store.registroActual() ?: return r
        return if (repo.asegurarToken(reg, forzar = true) is TokenResult.Ok) llamada() else r
    }

    private fun leerMiRecinto(j: JSONObject): MiRecinto {
        val rec = j.optJSONObject("recinto")
        val lista = j.optJSONArray("checklist")
        val ultima = j.optJSONObject("ultimaVerificacion")
        return MiRecinto(
            recinto = rec?.let {
                RecintoAsignado(
                    id = it.optLong("id"),
                    codigo = it.optString("codigo"),
                    nombre = it.optString("nombre"),
                    municipio = it.optString("municipio").takeIf { m -> m.isNotBlank() && m != "null" },
                    estado = it.optString("estado_verificacion", "pendiente"),
                    latitud = if (it.isNull("latitud")) null else it.optDouble("latitud"),
                    longitud = if (it.isNull("longitud")) null else it.optDouble("longitud"),
                )
            },
            checklist = (0 until (lista?.length() ?: 0)).map { i ->
                val c = lista!!.getJSONObject(i)
                CondicionRecinto(c.optString("clave"), c.optString("texto"))
            },
            radioMetros = j.optInt("radioMetros", 300),
            ultimaCumple = ultima?.optBoolean("cumple"),
            ultimaFecha = ultima?.optString("creado_en"),
            misMesas = j.optJSONArray("misMesas")?.let { a ->
                (0 until a.length()).map { a.getJSONObject(it).optInt("numero") }
            }.orEmpty(),
        )
    }

    fun cargarRutaRecinto() {
        viewModelScope.launch {
            val reg = registro.value ?: store.registroActual()
            val catalogo = maletaUi.value.recintos.ifEmpty {
                api.listarRecintos(reg?.circunscripcion)
            }
            val pos = ubicacionActual() ?: return@launch
            val destino = catalogo.firstOrNull { it.codigo == maletaUi.value.recintoCodigo }
                ?: catalogo.minByOrNull { lugar ->
                    val la = lugar.latitud
                    val lo = lugar.longitud
                    if (la != null && lo != null) {
                        distanciaMetros(pos.first, pos.second, la, lo)
                    } else {
                        Double.MAX_VALUE
                    }
                }
                ?: return@launch
            val la = destino.latitud ?: return@launch
            val lo = destino.longitud ?: return@launch
            val via = api.rutaPorCarretera(pos.first, pos.second, la, lo)
            val puntos = via.ifEmpty { listOf(pos.first to pos.second, la to lo) }
            rutaRecinto.value = RutaRecinto(
                origenLat = pos.first,
                origenLon = pos.second,
                destinoLat = la,
                destinoLon = lo,
                destinoCodigo = destino.codigo,
                destinoNombre = destino.nombre,
                municipio = destino.municipio ?: reg?.municipio,
                provincia = destino.provincia ?: reg?.provincia,
                via = puntos,
            )
        }
    }

    /**
     * Ruta optimizada para la zona del responsable: recintos de su municipio y
     * provincia (o los más cercanos de su circunscripción si el catálogo no
     * trae esos campos). Ordena las paradas con el vecino más cercano y pide
     * a OSRM la traza por carretera pasando por todas.
     */
    fun cargarRutaZona() {
        if (cargandoRutaZona.value) return
        viewModelScope.launch {
            cargandoRutaZona.value = true
            rutaZonaError.value = null
            try {
                val reg = registro.value ?: store.registroActual() ?: run {
                    rutaZonaError.value = "Completa tu registro para ver la ruta asignada."
                    return@launch
                }
                val pos = ubicacionActual()
                if (pos == null) {
                    rutaZonaError.value =
                        "Activa la ubicación del teléfono para calcular tu ruta."
                    return@launch
                }

                // Catálogo de la zona: recintos del municipio registrado (en
                // cualquier circunscripción) + los de su circunscripción como
                // respaldo. Así Quillacollo, por ejemplo, no pierde recintos
                // repartidos entre las circunscripciones 27 y 28.
                val porMunicipio = api.listarRecintos(null, q = reg.municipio)
                val porCircunscripcion = api.listarRecintos(reg.circunscripcion)
                val catalogo = (maletaUi.value.recintos + porMunicipio + porCircunscripcion)
                    .distinctBy { it.id }

                val conGps = catalogo.filter {
                    it.latitud != null && it.longitud != null &&
                        it.latitud!!.isFinite() && it.longitud!!.isFinite()
                }

                val texto = { valor: String? -> valor?.trim().orEmpty().lowercase() }
                val porZona = conGps.filter { lugar ->
                    val mun = texto(lugar.municipio)
                    val prov = texto(lugar.provincia)
                    val munReg = texto(reg.municipio)
                    val provReg = texto(reg.provincia)
                    (mun.isNotBlank() && mun == munReg) ||
                        (prov.isNotBlank() && prov == provReg)
                }

                if (porZona.isEmpty()) {
                    rutaZonaError.value =
                        "No se pudieron cargar los recintos de ${reg.municipio}. " +
                            "Revisa la conexión e inténtalo de nuevo."
                    return@launch
                }

                val distanciaA: (Lugar) -> Double = { lugar ->
                    distanciaMetros(pos.first, pos.second, lugar.latitud!!, lugar.longitud!!)
                }
                val recintosZona = porZona.sortedBy(distanciaA).take(60)

                // Vecino más cercano desde la posición actual (máximo 3 paradas).
                val paradas = mutableListOf<Lugar>()
                var actual: Pair<Double, Double> = pos
                repeat(3) {
                    val siguiente = recintosZona
                        .filter { it !in paradas }
                        .minByOrNull {
                            distanciaMetros(actual.first, actual.second, it.latitud!!, it.longitud!!)
                        }
                        ?: return@repeat
                    paradas.add(siguiente)
                    actual = siguiente.latitud!! to siguiente.longitud!!
                }

                val puntosRuta = listOf(pos) + paradas.map { it.latitud!! to it.longitud!! }
                val traza = api.rutaPorPuntos(puntosRuta)
                val via = if (traza.size > 1) {
                    traza
                } else {
                    var ultimo: Pair<Double, Double> = pos
                    buildList {
                        paradas.forEach { parada ->
                            val destino = parada.latitud!! to parada.longitud!!
                            add(ultimo)
                            add(destino)
                            ultimo = destino
                        }
                    }
                }

                rutaZona.value = RutaZona(
                    origenLat = pos.first,
                    origenLon = pos.second,
                    recintosZona = recintosZona,
                    paradas = paradas,
                    via = via,
                    municipio = reg.municipio,
                    provincia = reg.provincia,
                )
            } finally {
                cargandoRutaZona.value = false
            }
        }
    }

    /**
     * Escaneo continuo: valida el QR, registra la maleta si es nueva y, si ya
     * existe, devuelve el siguiente paso de la cadena. La geocerca la valida
     * el servidor con la ubicación enviada.
     */
    fun procesarEscaneo(payload: String) {
        val limpio = payload.trim()
        if (limpio.isEmpty()) {
            maletaUi.value = maletaUi.value.copy(
                error = "No se detectó ningún código en el QR.",
            )
            return
        }
        if (maletaUi.value.cargando) return
        maletaUi.value = maletaUi.value.copy(
            cargando = true,
            validacion = null,
            error = null,
            aviso = null,
        )
        viewModelScope.launch {
            val pos = ubicacionActual()
            if (pos == null) {
                maletaUi.value = maletaUi.value.copy(
                    cargando = false,
                    error = "Active el GPS y la ubicación de alta precisión. " +
                        "La geocerca de 300 m es obligatoria para registrar o mover la maleta.",
                )
                return@launch
            }
            val cdlId = maletaUi.value.cdlId
            val r = api.validarQr(limpio, pos.first, pos.second, cdlId)
            if (!r.ok) {
                maletaUi.value = maletaUi.value.copy(
                    cargando = false,
                    error = mensajeError(r.code, r.mensaje()),
                )
                return@launch
            }
            val j = r.json()
            if (j == null || !j.optBoolean("valido", true)) {
                maletaUi.value = maletaUi.value.copy(
                    cargando = false,
                    error = j?.optString("mensaje").orEmpty()
                        .ifBlank { "QR no válido o alterado." },
                )
                return@launch
            }

            if (j.optBoolean("existe", false)) {
                val maleta = j.optJSONObject("maleta")
                val recinto = maleta?.texto("recinto_codigo").orEmpty()
                maletaUi.value = maletaUi.value.copy(
                    cargando = false,
                    validacion = j,
                    recintoCodigo = recinto.ifBlank { maletaUi.value.recintoCodigo },
                )
                return@launch
            }

            // Maleta nueva: el primer escaneo en el CDL la registra.
            val alta = api.registrarMaleta(
                codigo = limpio,
                cdlId = cdlId,
                lat = pos.first,
                lon = pos.second,
                recintoCodigo = maletaUi.value.recintoCodigo,
            )
            if (!alta.ok) {
                maletaUi.value = maletaUi.value.copy(
                    cargando = false,
                    error = mensajeError(alta.code, alta.mensaje()),
                )
                return@launch
            }
            val mensaje = alta.json()?.optString("mensaje").orEmpty()
            // Se vuelve a validar para traer distancia, siguiente paso y lugar.
            val refresco = api.validarQr(limpio, pos.first, pos.second, cdlId)
            maletaUi.value = maletaUi.value.copy(
                cargando = false,
                validacion = refresco.json(),
                aviso = mensaje.ifBlank { "Maleta registrada en el CDL." },
                error = null,
            )
        }
    }

    /** Confirma el siguiente paso de la cadena para la maleta escaneada. */
    fun avanzarMaleta(transporte: String? = null) {
        val j = maletaUi.value.validacion ?: return
        if (maletaUi.value.registrando) return
        val maleta = j.optJSONObject("maleta") ?: return
        val codigo = maleta.texto("codigo_qr")
        val tipo = j.texto("siguienteEvento")
        if (codigo.isBlank() || tipo.isBlank()) {
            maletaUi.value = maletaUi.value.copy(
                error = "La cadena de estados de esta maleta ya está completa.",
            )
            return
        }
        if (!j.optBoolean("puedeAvanzar", false)) {
            maletaUi.value = maletaUi.value.copy(
                error = j.optString("mensaje").ifBlank {
                    "El teléfono está fuera de la geocerca de 300 m."
                },
            )
            return
        }
        val recinto = maleta.texto("recinto_codigo").ifBlank {
            maletaUi.value.recintoCodigo.orEmpty()
        }
        if (tipo == "en_camino" && recinto.isBlank()) {
            maletaUi.value = maletaUi.value.copy(
                error = "Seleccione el recinto destino antes de marcar «en camino».",
            )
            return
        }
        maletaUi.value = maletaUi.value.copy(
            registrando = true,
            error = null,
            aviso = null,
        )
        viewModelScope.launch {
            val pos = ubicacionActual()
            if (pos == null) {
                maletaUi.value = maletaUi.value.copy(
                    registrando = false,
                    error = "Active el GPS: la geocerca de 300 m es obligatoria.",
                )
                return@launch
            }
            val r = repo.registrarEventoMaleta(
                codigo = codigo,
                tipo = tipo,
                lat = pos.first,
                lon = pos.second,
                recinto = recinto.ifBlank { null },
                observaciones = null,
                foto = null,
                cdlId = maletaUi.value.cdlId,
                transporte = transporte?.takeIf { tipo == "en_camino" },
            )
            if (r.pendiente) {
                maletaUi.value = maletaUi.value.copy(
                    registrando = false,
                    validacion = null,
                    aviso = r.mensaje,
                )
                cargarDatos()
                return@launch
            }
            if (!r.ok) {
                maletaUi.value = maletaUi.value.copy(
                    registrando = false,
                    error = r.mensaje,
                )
                cargarDatos()
                return@launch
            }
            val refresco = api.validarQr(codigo, pos.first, pos.second, maletaUi.value.cdlId)
            val nuevo = refresco.json()
            maletaUi.value = maletaUi.value.copy(
                registrando = false,
                validacion = nuevo ?: maletaUi.value.validacion,
                aviso = r.mensaje,
                error = null,
            )
            cargarDatos()
            mensajes.tryEmit(r.mensaje)
        }
    }

    fun limpiarMaleta() {
        maletaUi.value = maletaUi.value.copy(
            validacion = null,
            error = null,
            aviso = null,
            cargando = false,
            registrando = false,
        )
    }

    /** Oculta el aviso actual sin volver a mostrarlo hasta salir de la zona. */
    fun descartarAvisoRecinto() {
        recintoCercano.value = null
    }

    /**
     * Detecta entrada a la geocerca de 300 m de cualquier recinto del catálogo
     * (o del destino calculado) y expone el recinto para que la UI lo avise.
     * Usa histéresis de 350 m para que el diálogo no parpadee en el borde.
     */
    private suspend fun revisarGeocercaRecinto() {
        val pos = ubicacionActual() ?: return
        val reg = registro.value ?: store.registroActual() ?: return

        val candidatos = maletaUi.value.recintos
            .filter {
                it.tipo == "recinto" && it.latitud != null && it.longitud != null &&
                    it.latitud!!.isFinite() && it.longitud!!.isFinite()
            }
            .toMutableList()

        rutaRecinto.value?.let { r ->
            if (candidatos.none { it.codigo == r.destinoCodigo }) {
                candidatos.add(
                    Lugar(
                        id = -1,
                        codigo = r.destinoCodigo,
                        nombre = r.destinoNombre,
                        tipo = "recinto",
                        latitud = r.destinoLat,
                        longitud = r.destinoLon,
                        circunscripcion = reg.circunscripcion,
                        municipio = r.municipio,
                        provincia = r.provincia,
                    ),
                )
            }
        }
        if (candidatos.isEmpty()) return

        val distancias = candidatos.map { lugar ->
            lugar to distanciaMetros(
                pos.first,
                pos.second,
                lugar.latitud!!,
                lugar.longitud!!,
            )
        }
        val dentro = distancias.filter { it.second <= RADIO_GEOCERCA_M }
            .minByOrNull { it.second }
        if (dentro != null) {
            if (ultimoAvisoRecinto != dentro.first.codigo) {
                ultimoAvisoRecinto = dentro.first.codigo
                recintoCercano.value = dentro.first
            }
        } else if (distancias.minOf { it.second } > RADIO_GEOCERCA_M + 50) {
            ultimoAvisoRecinto = null
            if (recintoCercano.value != null) recintoCercano.value = null
        }
    }

    private suspend fun ubicacionActual(): Pair<Double, Double>? {
        var lat = tracking.value.ultima?.lat
        var lon = tracking.value.ultima?.lon
        if (lat == null || lon == null) {
            val loc = withTimeoutOrNull(6_000) { LocationUtils.actual(ctx) }
            lat = loc?.latitude
            lon = loc?.longitude
        }
        return if (lat != null && lon != null) lat to lon else null
    }

    private fun distanciaMetros(
        lat1: Double,
        lon1: Double,
        lat2: Double,
        lon2: Double,
    ): Double {
        val salida = FloatArray(1)
        android.location.Location.distanceBetween(lat1, lon1, lat2, lon2, salida)
        return salida[0].toDouble()
    }

    private fun mensajeError(code: Int, mensaje: String): String = when (code) {
        0 -> "Sin conexión con el servidor. El escaneo requiere red para validar la geocerca."
        401 -> "El token del dispositivo venció. Sincronice para renovarlo."
        403 -> mensaje.ifBlank { "Fuera de la geocerca de 300 m." }
        else -> mensaje.ifBlank { "El servidor rechazó la operación (HTTP $code)." }
    }

    // ------------------------------------------------------------- servidor

    fun guardarServidor(url: String) {
        val limpio = url.trim().trimEnd('/')
        if (!limpio.startsWith("http://") && !limpio.startsWith("https://")) {
            mensajes.tryEmit("La dirección debe iniciar con http:// o https://")
            return
        }
        viewModelScope.launch {
            store.guardarServidor(limpio)
            store.limpiarToken()
            servidorUrl.value = limpio
            val msg = repo.probarConexion()
            mensajes.tryEmit(msg)
        }
    }

    fun probarConexion() {
        viewModelScope.launch {
            mensajes.tryEmit(repo.probarConexion())
        }
    }

    fun exportarCsv() {
        val reg = registro.value ?: return
        viewModelScope.launch {
            val file = repo.exportarCsv(reg)
            archivoExportado.value = file
            mensajes.tryEmit("CSV generado: ${file.name}")
        }
    }

    fun consumirArchivo() {
        archivoExportado.value = null
    }

    fun reiniciarDispositivo() {
        TrackingService.detener(ctx)
        viewModelScope.launch {
            repo.reiniciarDispositivo()
            bloqueo.value = null
            stats.value = Stats()
            alertas.value = emptyList()
            puntos.value = emptyList()
            maletaUi.value = MaletaUiState()
            registroUi.value = RegistroUiState()
            mensajes.tryEmit("Registro local eliminado. Puede registrar nuevamente el dispositivo.")
        }
    }
}
