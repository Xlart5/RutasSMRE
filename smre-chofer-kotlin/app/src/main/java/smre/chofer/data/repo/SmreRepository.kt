package smre.chofer.data.repo

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import smre.chofer.data.AlertaLocal
import smre.chofer.data.EventoMaleta
import smre.chofer.data.Punto
import smre.chofer.data.Registro
import smre.chofer.data.Stats
import smre.chofer.data.local.DbHelper
import smre.chofer.data.prefs.RegistroStore
import smre.chofer.data.remote.SmreApi
import smre.chofer.security.DeviceIdentity
import java.io.File
import java.time.Instant
import java.util.UUID

sealed interface RegistroResultado {
    data object Ok : RegistroResultado
    /** Dispositivo registrado, pero el CI ya pertenece a otro teléfono. */
    data class OkConAviso(val aviso: String) : RegistroResultado
    data class Offline(val mensaje: String) : RegistroResultado
    data class Bloqueado(val mensaje: String) : RegistroResultado
    data class Error(val mensaje: String) : RegistroResultado
}

sealed interface TokenResult {
    data object Ok : TokenResult
    data object Offline : TokenResult
    data class Bloqueado(val mensaje: String) : TokenResult
}

data class EventoMaletaResultado(
    val ok: Boolean,
    val pendiente: Boolean,
    val mensaje: String,
    val cuerpo: String? = null,
)

/**
 * Reglas de negocio comunes a la interfaz, el servicio de rastreo y el worker
 * de sincronización. La app funciona primero en local (offline-first) y luego
 * reconcilia con la API.
 */
class SmreRepository(
    private val context: Context,
    private val store: RegistroStore,
    private val db: DbHelper,
    private val api: SmreApi,
) {

    // ------------------------------------------------------------- identidad

    suspend fun registrar(reg: Registro): RegistroResultado {
        val intento = api.registrarDispositivo(reg)
        if (intento.ok && intento.token != null) {
            store.guardarToken(intento.token, intento.expiraEn)
            return intento.avisoNotario?.let { RegistroResultado.OkConAviso(it) }
                ?: RegistroResultado.Ok
        }

        // El IMEI ya existe: solo el mismo teléfono puede recuperar el acceso.
        if (intento.code == 409 || intento.code == 403) {
            val acceso = api.accederDispositivo(reg.imei, reg.fingerprint)
            if (acceso.ok && acceso.token != null) {
                store.guardarToken(acceso.token, acceso.expiraEn)
                return RegistroResultado.Ok
            }
            // El motivo del alta (código incorrecto, CI fuera del padrón, CI de
            // otro teléfono) es más útil que el del acceso ("no registrado").
            return RegistroResultado.Bloqueado(
                intento.mensaje ?: acceso.mensaje ?: "Este IMEI ya está vinculado a otro dispositivo.",
            )
        }

        if (intento.code == 0 || intento.code == 404 || intento.code >= 500) {
            return RegistroResultado.Offline(
                "El dispositivo quedó registrado localmente. Se validará con el TED al recuperar la conexión.",
            )
        }

        return RegistroResultado.Error(intento.mensaje ?: "No se pudo registrar el dispositivo.")
    }

    suspend fun asegurarToken(reg: Registro, forzar: Boolean = false): TokenResult {
        val expira = store.tokenExpira()
        val vigente = store.token()?.takeIf { expira > System.currentTimeMillis() + 5 * 60_000 }
        if (!forzar && vigente != null) return TokenResult.Ok

        val pendiente = store.registroPendiente.first()
        // Si el registro nunca llegó al servidor, se reintenta primero el alta.
        if (store.token() == null || pendiente) {
            val alta = api.registrarDispositivo(reg)
            if (alta.ok && alta.token != null) {
                store.guardarToken(alta.token, alta.expiraEn)
                store.marcarServidorOk()
                return TokenResult.Ok
            }
            if (alta.code == 403) {
                return TokenResult.Bloqueado(
                    alta.mensaje ?: "Este IMEI está vinculado a otro dispositivo.",
                )
            }
        }

        val acceso = api.accederDispositivo(reg.imei, reg.fingerprint)
        if (acceso.ok && acceso.token != null) {
            store.guardarToken(acceso.token, acceso.expiraEn)
            store.marcarServidorOk()
            return TokenResult.Ok
        }
        if (acceso.code == 403) {
            return TokenResult.Bloqueado(
                acceso.mensaje ?: "Este IMEI está vinculado a otro dispositivo.",
            )
        }
        // El servidor ya no conoce este teléfono (base restaurada o cambio de
        // servidor): se vuelve a dar de alta con el registro guardado.
        if (acceso.code == 404) {
            val alta = api.registrarDispositivo(reg)
            if (alta.ok && alta.token != null) {
                store.guardarToken(alta.token, alta.expiraEn)
                store.marcarServidorOk()
                return TokenResult.Ok
            }
        }
        return TokenResult.Offline
    }

    // ----------------------------------------------------------- sincronía

    suspend fun enviarPendientes(limite: Int = 200): Int = withContext(Dispatchers.IO) {
        val reg = store.registroActual() ?: return@withContext 0
        asegurarToken(reg)

        var enviados = 0
        repeat(5) {
            val lote = db.pendientes(limite)
            if (lote.isEmpty()) return@repeat
            val r = api.enviarLote(lote)
            if (r.ok) {
                db.marcarEnviados(lote.map { it.id })
                enviados += lote.size
                if (lote.size < limite) return@repeat
            } else if (r.code == 401) {
                val token = asegurarToken(reg, forzar = true)
                if (token is TokenResult.Ok) {
                    val reintento = api.enviarLote(lote)
                    if (reintento.ok) {
                        db.marcarEnviados(lote.map { it.id })
                        enviados += lote.size
                    }
                }
                return@withContext enviados
            } else {
                return@withContext enviados
            }
        }
        db.limpiarPuntosSincronizados(System.currentTimeMillis() - 7L * 24 * 60 * 60 * 1000)
        enviados
    }

    suspend fun enviarMaletasPendientes(): Int = withContext(Dispatchers.IO) {
        var enviados = 0
        for (e in db.maletasPendientes()) {
            val r = api.registrarEventoMaleta(
                codigo = e.codigo,
                tipo = e.tipo,
                lat = e.lat,
                lon = e.lon,
                recintoCodigo = e.recinto,
                observaciones = e.observaciones,
                foto = e.fotoPath?.let { File(it) },
                capturadoEn = e.ts,
            )
            if (r.ok) {
                db.marcarMaletaEnviada(e.id)
                enviados++
            } else if (r.code == 401 || r.code == 0) {
                break
            } else {
                // 400/403/409: el evento ya no es válido (fuera de geocerca,
                // estado desactualizado, etc.). Se descarta para no reintentar
                // indefinidamente, pero se avisa al notario y al TED: el
                // escaneo se hizo sin señal y el notario cree que quedó.
                db.eliminarMaletaPendiente(e.id)
                val hora = java.text.SimpleDateFormat("dd/MM HH:mm", java.util.Locale.getDefault()).format(java.util.Date(e.ts))
                crearAlerta(
                    tipo = "ESCANEO_RECHAZADO",
                    mensaje = "El escaneo sin señal de la maleta ${e.codigo} (${hora}) fue rechazado al sincronizar: ${r.mensaje()}",
                    severidad = "alta",
                    lat = e.lat,
                    lon = e.lon,
                )
            }
        }
        enviados
    }

    // Evita que la sincronización del servicio y la subida inmediata desde la
    // UI envíen la misma alerta dos veces.
    private val mutexAlertas = Mutex()

    suspend fun enviarAlertasPendientes(): Int = mutexAlertas.withLock {
        withContext(Dispatchers.IO) {
            val reg = store.registroActual() ?: return@withContext 0
            if (reg.choferId.isBlank()) return@withContext 0
            var enviados = 0
            for (a in db.alertasPendientes()) {
                val r = api.enviarAlerta(a, reg.choferId)
                if (r.ok) {
                    db.marcarAlertaEnviada(a.id)
                    enviados++
                } else if (r.code == 401 || r.code == 0) {
                    break
                } else {
                    // 400/403: la alerta no podrá subirse nunca; se deja en local
                    // para no reintentar en cada sincronización.
                    db.marcarAlertaEnviada(a.id)
                }
            }
            enviados
        }
    }

    suspend fun sincronizarTodo(): Stats = withContext(Dispatchers.IO) {
        enviarPendientes()
        enviarAlertasPendientes()
        enviarMaletasPendientes()
        stats()
    }

    // -------------------------------------------------------------- maletas

    suspend fun registrarEventoMaleta(
        codigo: String,
        tipo: String,
        lat: Double?,
        lon: Double?,
        recinto: String?,
        observaciones: String?,
        foto: File?,
        cdlId: Long? = null,
        transporte: String? = null,
    ): EventoMaletaResultado = withContext(Dispatchers.IO) {
        val evento = EventoMaleta(
            id = UUID.randomUUID().toString(),
            codigo = codigo,
            tipo = tipo,
            lat = lat,
            lon = lon,
            recinto = recinto,
            observaciones = observaciones,
            fotoPath = foto?.absolutePath,
            ts = System.currentTimeMillis(),
            enviado = false,
        )
        db.insertarMaletaPendiente(evento)

        val r = api.registrarEventoMaleta(
            codigo = codigo,
            tipo = tipo,
            lat = lat,
            lon = lon,
            recintoCodigo = recinto,
            observaciones = observaciones,
            foto = foto,
            cdlId = cdlId,
            transporte = transporte,
            capturadoEn = evento.ts,
        )
        when {
            r.ok -> {
                db.marcarMaletaEnviada(evento.id)
                EventoMaletaResultado(
                    true,
                    false,
                    "Evento registrado y sincronizado.",
                    r.body,
                )
            }
            // Sin red o token vencido: queda en cola para el próximo sync.
            r.code == 0 || r.code == 401 -> EventoMaletaResultado(
                false,
                true,
                "Sin conexión: el evento quedó en la cola local y se enviará automáticamente.",
            )
            else -> {
                // Rechazo del servidor (geocerca, estado, etc.): no debe
                // reintentarse en cada sincronización.
                db.eliminarMaletaPendiente(evento.id)
                EventoMaletaResultado(false, false, r.mensaje(), r.body)
            }
        }
    }

    // --------------------------------------------------------------- alertas

    suspend fun crearAlerta(
        tipo: String,
        mensaje: String,
        severidad: String = "media",
        lat: Double? = null,
        lon: Double? = null,
    ): AlertaLocal = withContext(Dispatchers.IO) {
        val a = AlertaLocal(
            id = UUID.randomUUID().toString(),
            tipo = tipo,
            severidad = severidad,
            mensaje = mensaje,
            lat = lat,
            lon = lon,
            ts = System.currentTimeMillis(),
            enviada = false,
            leida = false,
        )
        db.insertarAlerta(a)
        a
    }

    // ---------------------------------------------------------------- stats

    suspend fun stats(): Stats = withContext(Dispatchers.IO) {
        val total = db.contarTotal()
        val pend = db.contarPendientes()
        Stats(
            total = total,
            pendientes = pend,
            enviados = total - pend,
            alertas = db.contarAlertas(),
            alertasSinLeer = db.contarAlertasSinLeer(),
            maletasPendientes = db.contarMaletasPendientes(),
        )
    }

    suspend fun ultimosPuntos(limite: Int = 120): List<Punto> = withContext(Dispatchers.IO) {
        db.ultimos(limite)
    }

    suspend fun alertas(limite: Int = 100): List<AlertaLocal> = withContext(Dispatchers.IO) {
        db.alertas(limite)
    }

    suspend fun marcarAlertaLeida(id: String) = withContext(Dispatchers.IO) {
        db.marcarAlertaLeida(id)
    }

    suspend fun marcarTodasAlertasLeidas() = withContext(Dispatchers.IO) {
        db.marcarTodasLeidas()
    }

    // --------------------------------------------------------------- CSV

    suspend fun exportarCsv(reg: Registro): File = withContext(Dispatchers.IO) {
        val carpeta = File(context.cacheDir, "exportaciones").apply { mkdirs() }
        val archivo = File(carpeta, "smre_recorrido_${System.currentTimeMillis()}.csv")
        val puntos = db.ultimos(5000).sortedBy { it.ts }
        archivo.bufferedWriter().use { w ->
            w.write("imei,nombre,municipio,circunscripcion,fecha_hora,latitud,longitud,velocidad_kmh,precision_m,bateria_pct,enviado\n")
            puntos.forEach { p ->
                w.write(
                    listOf(
                        reg.imei,
                        reg.nombre,
                        reg.municipio,
                        reg.circunscripcion.toString(),
                        Instant.ofEpochMilli(p.ts).toString(),
                        p.lat.toString(),
                        p.lon.toString(),
                        p.velocidadKmh.toString(),
                        p.precisionM?.toString() ?: "",
                        p.bateria?.toString() ?: "",
                        if (p.enviado) "si" else "no",
                    ).joinToString(",") { campo -> "\"${campo.replace("\"", "\"\"")}\"" },
                )
                w.write("\n")
            }
        }
        archivo
    }

    suspend fun probarConexion(): String = withContext(Dispatchers.IO) {
        val r = api.salud()
        if (r.ok) {
            val j = r.json()
            "Conexión correcta con ${j?.optString("service") ?: "SMRE API"}"
        } else {
            "Sin conexión (${r.code}) ${r.mensaje()}"
        }
    }

    fun hashDispositivo(imei: String): String = DeviceIdentity.hashDispositivo(imei)

    /** Restablece el teléfono para una demostración: borra registro, cola y alertas locales. */
    suspend fun reiniciarDispositivo() = withContext(Dispatchers.IO) {
        db.limpiarTodo()
        store.limpiarRegistro()
    }

    fun jsonDeValidacion(payload: String, lat: Double?, lon: Double?): JSONObject = JSONObject().apply {
        put("payload", payload)
        lat?.let { put("latitud", it) }
        lon?.let { put("longitud", it) }
    }
}
