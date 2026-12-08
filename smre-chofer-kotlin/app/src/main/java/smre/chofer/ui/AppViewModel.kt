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
    /** Código de la última maleta escaneada en «Mis maletas», para resaltarla. */
    val ultimaEscaneada: String? = null,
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
                // inmediato con los datos locales aunque no haya red. Se fuerza
                // la renovación para saber al abrir si el TED lo desvinculó.
                viewModelScope.launch {
                    when (val t = repo.asegurarToken(reg, forzar = true)) {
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
        codigoActivacion: String,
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
        val codigo = codigoActivacion.uppercase().filter { it.isLetterOrDigit() }
        if (codigo.length != 8) {
            registroUi.value = RegistroUiState(error = "Escriba el código de activación de 8 caracteres que le entregó el TED.")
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
                codigoActivacion = codigo,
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
     * Escaneo al subir la maleta al bus: queda en el vehículo del notario
     * (en camino), todavía sin dueño. El servidor rechaza una maleta que ya
     * va en otro vehículo o una de más.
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
                j.optString("siguienteEvento") != "en_camino" ->
                    viajeUi.value = viajeUi.value.copy(trabajando = false, aviso = "La maleta $codigo ya está escaneada (${j.optString("estadoEtiqueta")}).")
                !j.optBoolean("puedeAvanzar") -> viajeUi.value = viajeUi.value.copy(trabajando = false, error = mensaje)
                else -> {
                    val r = conToken {
                        api.registrarEventoMaleta(codigo, "en_camino", pos.first, pos.second, null, null, null)
                    }
                    viajeUi.value = if (r.ok) {
                        viajeUi.value.copy(trabajando = false, aviso = "Maleta $codigo subida al vehículo.")
                    } else {
                        viajeUi.value.copy(trabajando = false, error = r.mensaje())
                    }
                }
            }
            cargarMiViaje()
        }
    }

    /**
     * Escaneo en «Mis maletas»: la maleta pasa directo a su siguiente estado
     * (llegada al recinto, salida de regreso o llegada al CDL), sin pantallas
     * de confirmación. El servidor valida la geocerca y que sea del vehículo.
     */
    fun escanearEntrega(payload: String) {
        val limpio = payload.trim()
        if (limpio.isEmpty() || viajeUi.value.trabajando) return
        viewModelScope.launch {
            viajeUi.value = viajeUi.value.copy(trabajando = true, error = null, aviso = null)
            val pos = posicionFresca()
            if (pos == null) {
                viajeUi.value = viajeUi.value.copy(trabajando = false, error = "Active el GPS: la entrega exige estar en su recinto.")
                return@launch
            }
            val v = conToken { api.validarQr(limpio, pos.first, pos.second) }
            if (v.code == 0) {
                // Sin señal (recintos rurales): se guarda con su hora real.
                guardarEntregaSinSenal(limpio, pos)
                return@launch
            }
            val j = v.json()
            if (!v.ok || j == null) {
                viajeUi.value = viajeUi.value.copy(trabajando = false, error = v.mensaje())
                return@launch
            }
            val codigo = j.optString("codigo")
            val siguiente = j.optString("siguienteEvento").takeIf { it.isNotBlank() && it != "null" }
            val mensaje = j.optString("mensaje")
            when {
                j.optBoolean("esAjena") -> viajeUi.value = viajeUi.value.copy(trabajando = false, error = mensaje, ultimaEscaneada = null)
                !j.optBoolean("existe") -> viajeUi.value = viajeUi.value.copy(
                    trabajando = false,
                    error = "La maleta $codigo no está registrada en el CDL.",
                    ultimaEscaneada = null,
                )
                siguiente == null -> viajeUi.value = viajeUi.value.copy(
                    trabajando = false,
                    aviso = "La maleta $codigo ya volvió al CDL.",
                    ultimaEscaneada = codigo,
                )
                siguiente in setOf("registro", "salida_cdl", "en_camino") -> viajeUi.value = viajeUi.value.copy(
                    trabajando = false,
                    error = "La maleta $codigo todavía no subió al bus. Escanéela en «Subir maletas al bus».",
                    ultimaEscaneada = null,
                )
                !j.optBoolean("puedeAvanzar") -> viajeUi.value = viajeUi.value.copy(trabajando = false, error = mensaje, ultimaEscaneada = null)
                else -> {
                    val r = conToken { api.registrarEventoMaleta(codigo, siguiente, pos.first, pos.second, null, null, null) }
                    viajeUi.value = if (r.ok) {
                        val hecho = when (siguiente) {
                            "llegada_recinto" -> "entregada en su recinto"
                            "salida_recinto" -> "sale de regreso al CDL"
                            "llegada_cdl" -> "devuelta al CDL"
                            else -> "registrada"
                        }
                        viajeUi.value.copy(trabajando = false, aviso = "Maleta $codigo $hecho.", ultimaEscaneada = codigo)
                    } else {
                        viajeUi.value.copy(trabajando = false, error = r.mensaje(), ultimaEscaneada = null)
                    }
                }
            }
            cargarMiViaje()
        }
    }

    /**
     * Escaneo en «Mis maletas» sin señal. La maleta debe figurar en el viaje
     * descargado; su siguiente estado se deduce del último estado conocido. El
     * evento queda en el celular con la hora y la posición del escaneo, y se
     * envía solo al recuperar la señal: el servidor valida ahí la geocerca y,
     * si lo rechaza, se avisa al notario y al TED.
     */
    private suspend fun guardarEntregaSinSenal(payload: String, pos: Pair<Double, Double>) {
        val partes = payload.split('|')
        val codigo = (if (partes.size == 3 && partes[0] == "SMRE1") partes[1] else payload).trim().uppercase()
        val datos = viajeUi.value.datos
        val conocida = (datos?.misMaletas.orEmpty() + datos?.maletas.orEmpty())
            .firstOrNull { it.codigo.equals(codigo, ignoreCase = true) }
        val siguiente = when (conocida?.estado) {
            "en_camino" -> "llegada_recinto"
            "en_recinto" -> "salida_recinto"
            "en_retorno" -> "llegada_cdl"
            else -> null
        }
        if (conocida == null || siguiente == null) {
            viajeUi.value = viajeUi.value.copy(
                trabajando = false,
                error = if (conocida == null) "Sin señal y la maleta $codigo no figura en su viaje. Escanéela cuando tenga señal."
                else "Sin señal: la maleta $codigo no tiene un paso pendiente que se pueda guardar sin conexión.",
                ultimaEscaneada = null,
            )
            return
        }
        val r = repo.registrarEventoMaleta(
            codigo = codigo,
            tipo = siguiente,
            lat = pos.first,
            lon = pos.second,
            recinto = null,
            observaciones = null,
            foto = null,
        )
        if (!r.pendiente && !r.ok) {
            viajeUi.value = viajeUi.value.copy(trabajando = false, error = r.mensaje, ultimaEscaneada = null)
            return
        }
        val nuevo = when (siguiente) {
            "llegada_recinto" -> "en_recinto"
            "salida_recinto" -> "en_retorno"
            else -> "en_cdl"
        }
        val hora = java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date())
        fun actualizar(l: List<smre.chofer.data.MaletaViaje>) =
            l.map { if (it.codigo.equals(codigo, ignoreCase = true)) it.copy(estado = nuevo) else it }
        viajeUi.value = viajeUi.value.copy(
            trabajando = false,
            datos = datos?.copy(maletas = actualizar(datos.maletas), misMaletas = actualizar(datos.misMaletas)),
            aviso = if (r.ok) "Maleta $codigo registrada." else
                "Sin señal: la maleta $codigo quedó registrada a las $hora en el celular y se enviará sola al volver la señal.",
            ultimaEscaneada = codigo,
        )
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
        val mias = j.optJSONArray("misMaletas")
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
            misMaletas = (0 until (mias?.length() ?: 0)).map { i ->
                val m = mias!!.getJSONObject(i)
                MaletaViaje(i + 1, texto(m, "codigo"), texto(m, "estado"))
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
        return when (val t = repo.asegurarToken(reg, forzar = true)) {
            is TokenResult.Ok -> llamada()
            is TokenResult.Bloqueado -> {
                bloqueo.value = t.mensaje
                r
            }
            else -> r
        }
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
    fun cargarRutaZona(forzar: Boolean = false) {
        if (cargandoRutaZona.value) return
        // La ruta ya calculada se guarda: al volver a la pestaña no se pide
        // otra vez al servidor ni a OSRM (sólo con el botón Actualizar).
        if (!forzar && rutaZona.value != null) return
        viewModelScope.launch {
            cargandoRutaZona.value = true
            rutaZonaError.value = null
            try {
                // La ruta es la del vehículo asignado en la planificación del
                // TED: sale del CDL y visita los recintos en el orden previsto.
                val r = conToken { api.miViaje() }
                val j = r.json()
                if (!r.ok || j == null) {
                    rutaZonaError.value = r.mensaje()
                    return@launch
                }
                val ruta = j.optJSONObject("ruta")
                val cdl = ruta?.optJSONObject("cdl")
                val cdlLat = cdl?.optDouble("lat")?.takeIf { it.isFinite() }
                val cdlLon = cdl?.optDouble("lon")?.takeIf { it.isFinite() }
                if (ruta == null || cdlLat == null || cdlLon == null) {
                    rutaZonaError.value = "Todavía no tiene vehículo ni ruta asignados. " +
                        "La ruta aparece cuando el TED confirma la planificación de rutas."
                    return@launch
                }
                val lista = ruta.optJSONArray("paradas")
                var miParada: Int? = null
                val paradas = (0 until (lista?.length() ?: 0)).mapNotNull { i ->
                    val p = lista!!.getJSONObject(i)
                    val la = p.optDouble("lat").takeIf { it.isFinite() } ?: return@mapNotNull null
                    val lo = p.optDouble("lon").takeIf { it.isFinite() } ?: return@mapNotNull null
                    val mia = p.optBoolean("esMiParada")
                    val eta = if (p.isNull("etaMinutos")) null else p.optInt("etaMinutos")
                    Lugar(
                        id = p.optLong("orden"),
                        codigo = if (mia) "Su parada" else eta?.let { "~$it min desde el CDL" } ?: "Parada",
                        nombre = p.optString("recinto"),
                        tipo = "recinto",
                        latitud = la,
                        longitud = lo,
                        municipio = p.optString("municipio").takeIf { it.isNotBlank() && it != "null" },
                    ).also { if (mia) miParada = i }
                }
                val puntos = listOf(cdlLat to cdlLon) + paradas.map { it.latitud!! to it.longitud!! }
                val traza = api.rutaPorPuntos(puntos)
                val placa = ruta.optJSONObject("vehiculo")?.optString("placa")?.takeIf { it.isNotBlank() && it != "null" }
                rutaZona.value = RutaZona(
                    origenLat = cdlLat,
                    origenLon = cdlLon,
                    recintosZona = paradas,
                    paradas = paradas,
                    via = if (traza.size > 1) traza else puntos,
                    municipio = placa?.let { "Vehículo $it" },
                    provincia = null,
                    origenTitulo = cdl.optString("nombre").ifBlank { "CDL" },
                    origenDetalle = "Salida del vehículo",
                    miParada = miParada,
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

    /**
     * Lleva al registro sin borrar los datos guardados: los puntos GPS y las
     * maletas que estén en cola se envían cuando el celular vuelva a vincularse.
     */
    fun volverAlRegistro() {
        TrackingService.detener(ctx)
        viewModelScope.launch {
            store.limpiarRegistro()
            bloqueo.value = null
            iniciado = false
            registroUi.value = RegistroUiState()
        }
    }
}
