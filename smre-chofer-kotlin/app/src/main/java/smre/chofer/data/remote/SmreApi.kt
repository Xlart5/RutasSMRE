package smre.chofer.data.remote

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import smre.chofer.data.AlertaLocal
import smre.chofer.data.Lugar
import smre.chofer.data.Punto
import smre.chofer.data.Registro
import smre.chofer.data.prefs.RegistroStore
import java.io.File
import java.time.Instant
import java.util.concurrent.TimeUnit

data class Respuesta(
    val code: Int,
    val body: String,
    val error: String? = null,
) {
    val ok: Boolean get() = error == null && code in 200..299
    val noEncontrado: Boolean get() = code == 404

    fun json(): JSONObject? = try {
        if (body.isBlank()) null else JSONObject(body)
    } catch (_: Exception) {
        null
    }

    fun jsonArray(): JSONArray? = try {
        if (body.isBlank()) null else JSONArray(body)
    } catch (_: Exception) {
        null
    }

    fun mensaje(): String {
        if (error != null) return error
        val j = json()
        return j?.optString("message")
            ?.takeIf { it.isNotBlank() }
            ?: body.take(220).ifBlank { "HTTP $code" }
    }
}

data class TokenDispositivo(
    val ok: Boolean,
    val token: String? = null,
    val expiraEn: Long = 0L,
    val code: Int = 0,
    val mensaje: String? = null,
    val sinSoporte: Boolean = false,
    /** Aviso del servidor cuando el CI no pudo vincularse a este teléfono. */
    val avisoNotario: String? = null,
)

/**
 * Cliente HTTP del SMRE. Usa OkHttp + JSON nativo, con el token del dispositivo
 * en la cabecera Authorization cuando el backend tiene autenticación activa.
 */
class SmreApi(private val store: RegistroStore) {

    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(40, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        // Hora del celular al enviar: el servidor la compara con la suya y
        // corrige la hora de los puntos y escaneos si el reloj está mal.
        .addInterceptor { chain ->
            chain.proceed(
                chain.request().newBuilder()
                    .header("X-Hora-Dispositivo", System.currentTimeMillis().toString())
                    .build(),
            )
        }
        .build()

    private suspend fun base(): String =
        store.servidorActual().trim().trimEnd('/').let {
            if (it.startsWith("http://") || it.startsWith("https://")) it else "http://$it"
        }

    private suspend fun autorizacion(): String? =
        store.token()?.takeIf { it.isNotBlank() }?.let { "Bearer $it" }

    // ------------------------------------------------------------- genéricos

    private suspend fun postJson(
        path: String,
        body: JSONObject,
        auth: Boolean = true,
    ): Respuesta = withContext(Dispatchers.IO) {
        try {
            val builder = Request.Builder()
                .url("${base()}$path")
                .post(body.toString().toRequestBody(jsonType))
                .header("Accept", "application/json")
            if (auth) autorizacion()?.let { builder.header("Authorization", it) }
            client.newCall(builder.build()).execute().use {
                Respuesta(it.code, it.body?.string() ?: "")
            }
        } catch (e: Exception) {
            Respuesta(0, "", e.message ?: "Sin conexión con el servidor")
        }
    }

    private suspend fun get(path: String, auth: Boolean = true): Respuesta =
        withContext(Dispatchers.IO) {
            try {
                val builder = Request.Builder()
                    .url("${base()}$path")
                    .get()
                    .header("Accept", "application/json")
                if (auth) autorizacion()?.let { builder.header("Authorization", it) }
                client.newCall(builder.build()).execute().use {
                    Respuesta(it.code, it.body?.string() ?: "")
                }
            } catch (e: Exception) {
                Respuesta(0, "", e.message ?: "Sin conexión con el servidor")
            }
        }

    // ------------------------------------------------------------- identidad

    suspend fun registrarDispositivo(reg: Registro): TokenDispositivo {
        val body = JSONObject().apply {
            put("imei", reg.imei)
            put("imeiFuente", reg.imeiFuente)
            put("nombre", reg.nombre)
            put("cargo", reg.cargo)
            put("circunscripcion", reg.circunscripcion)
            put("municipio", reg.municipio)
            put("provincia", reg.provincia)
            put("carnet", reg.carnet)
            put("choferId", reg.choferId)
            put("fingerprint", reg.fingerprint)
            // Código de activación del TED: obligatorio para vincular un celular nuevo.
            if (reg.codigoActivacion.isNotBlank()) put("codigoActivacion", reg.codigoActivacion)
            // Datos del notario electoral (el servidor crea o vincula su ficha por CI).
            if (reg.nombres.isNotBlank()) put("nombres", reg.nombres)
            if (reg.apellidos.isNotBlank()) put("apellidos", reg.apellidos)
            if (reg.telefono.isNotBlank()) put("telefono", reg.telefono)
            if (reg.correo.isNotBlank()) put("correo", reg.correo)
            if (reg.domicilioDireccion.isNotBlank()) put("domicilioDireccion", reg.domicilioDireccion)
            val lat = reg.domicilioLat
            val lon = reg.domicilioLon
            if (lat != null && lon != null) {
                put("domicilioLat", lat)
                put("domicilioLon", lon)
            }
        }
        return parseToken(postJson("/dispositivos/registrar", body, auth = false))
    }

    suspend fun accederDispositivo(imei: String, fingerprint: String): TokenDispositivo {
        val body = JSONObject().apply {
            put("imei", imei)
            put("fingerprint", fingerprint)
        }
        return parseToken(postJson("/dispositivos/acceso", body, auth = false))
    }

    private fun parseToken(r: Respuesta): TokenDispositivo {
        if (r.ok) {
            val j = r.json()
            val token = j?.optString("token")?.takeIf { it.isNotBlank() }
            if (token != null) {
                val notario = j?.optJSONObject("notario")
                val aviso = notario
                    ?.takeIf { !it.optBoolean("vinculado", true) }
                    ?.optString("mensaje")
                    ?.takeIf { it.isNotBlank() }
                return TokenDispositivo(
                    ok = true,
                    token = token,
                    expiraEn = j?.optLong("expiraEn", 0L) ?: 0L,
                    code = r.code,
                    avisoNotario = aviso,
                )
            }
            return TokenDispositivo(false, code = r.code, mensaje = "Respuesta sin token")
        }
        return TokenDispositivo(
            ok = false,
            code = r.code,
            mensaje = r.mensaje(),
            sinSoporte = r.code == 404,
        )
    }

    suspend fun salud(): Respuesta = get("/health", auth = false)

    // ------------------------------------------------- verificación de recinto

    suspend fun miRecinto(): Respuesta = get("/recintos/mi-recinto")

    // ------------------------------------------------------ día del despliegue

    suspend fun miViaje(): Respuesta = get("/despliegue/mi-viaje")

    /** Inicia el recorrido: el servidor exige estar en el CDL con todas las maletas escaneadas. */
    suspend fun iniciarViaje(lat: Double, lon: Double): Respuesta =
        postJson("/despliegue/iniciar", JSONObject().apply {
            put("lat", lat)
            put("lon", lon)
        })

    /** Envía la verificación del recinto (multipart, hasta 5 fotos JPG). */
    suspend fun verificarRecinto(
        recintoId: Long,
        checklistJson: String,
        cumple: Boolean,
        observaciones: String,
        lat: Double,
        lon: Double,
        fotos: List<File>,
    ): Respuesta = withContext(Dispatchers.IO) {
        try {
            val builder = MultipartBody.Builder().setType(MultipartBody.FORM)
                .addFormDataPart("checklist", checklistJson)
                .addFormDataPart("cumple", cumple.toString())
                .addFormDataPart("latitud", lat.toString())
                .addFormDataPart("longitud", lon.toString())
            observaciones.trim().takeIf { it.isNotEmpty() }
                ?.let { builder.addFormDataPart("observaciones", it) }
            fotos.filter { it.exists() }.take(5).forEach { f ->
                builder.addFormDataPart("fotos", f.name, f.asRequestBody("image/jpeg".toMediaType()))
            }
            val req = Request.Builder()
                .url("${base()}/recintos/$recintoId/verificacion")
                .post(builder.build())
                .header("Accept", "application/json")
            autorizacion()?.let { req.header("Authorization", it) }
            client.newCall(req.build()).execute().use {
                Respuesta(it.code, it.body?.string() ?: "")
            }
        } catch (e: Exception) {
            Respuesta(0, "", e.message ?: "Sin conexión con el servidor")
        }
    }

    // ------------------------------------------------------------------- GPS

    suspend fun enviarPunto(p: Punto): Respuesta =
        postJson("/gps/punto", puntoJson(p))

    suspend fun enviarLote(puntos: List<Punto>): Respuesta {
        val arr = JSONArray()
        puntos.forEach { arr.put(puntoJson(it)) }
        return postJson("/gps/batch", JSONObject().put("puntos", arr))
    }

    private fun puntoJson(p: Punto): JSONObject = JSONObject().apply {
        put("eventId", p.id)
        put("choferId", p.choferId)
        p.rutaId?.let { put("rutaId", it) }
        put("dispositivoId", p.dispositivoId)
        put("latitud", p.lat)
        put("longitud", p.lon)
        put("velocidadKmh", p.velocidadKmh)
        p.precisionM?.let { put("precisionMetros", it) }
        p.bateria?.let { put("bateriaPct", it) }
        put("conectado", p.conectado)
        put("timestampEvento", Instant.ofEpochMilli(p.ts).toString())
        if (p.simulado) put("simulado", true)
    }

    // --------------------------------------------------------------- alertas

    /**
     * Envía una alerta local (SOS u observación) al panel del TED.
     * El servidor exige que `choferId` coincida con el token del dispositivo.
     */
    suspend fun enviarAlerta(a: AlertaLocal, choferId: String): Respuesta {
        val body = JSONObject().apply {
            put("tipo", a.tipo)
            put("mensaje", a.mensaje)
            put("severidad", a.severidad)
            put("choferId", choferId)
            a.lat?.let { put("latitud", it) }
            a.lon?.let { put("longitud", it) }
        }
        return postJson("/alertas", body)
    }

    // --------------------------------------------------------------- maletas

    /** CDL activos configurados en el servidor. */
    suspend fun listarCdls(): List<Lugar> = parseLugares(get("/maletas/cdl"))

    /** Recintos electorales de la circunscripción del responsable. */
    suspend fun listarRecintos(
        circunscripcion: Int?,
        q: String? = null,
    ): List<Lugar> {
        val params = buildList {
            circunscripcion?.let { add("circunscripcion=$it") }
            q?.trim()?.takeIf { it.isNotEmpty() }?.let {
                add("q=" + java.net.URLEncoder.encode(it, "UTF-8"))
            }
            add("limit=300")
        }
        return parseLugares(get("/maletas/recintos?" + params.joinToString("&")))
    }

    suspend fun crearRecinto(
        nombre: String,
        codigo: String?,
        lat: Double,
        lon: Double,
        circunscripcion: Int?,
        municipio: String?,
        provincia: String?,
        tipo: String = "recinto",
    ): Respuesta {
        val body = JSONObject().apply {
            put("nombre", nombre)
            codigo?.trim()?.takeIf { it.isNotEmpty() }?.let { put("codigo", it) }
            put("latitud", lat)
            put("longitud", lon)
            put("tipo", tipo)
            circunscripcion?.let { put("circunscripcion", it) }
            municipio?.trim()?.takeIf { it.isNotEmpty() }?.let { put("municipio", it) }
            provincia?.trim()?.takeIf { it.isNotEmpty() }?.let { put("provincia", it) }
        }
        return postJson("/maletas/recintos", body)
    }

    suspend fun validarQr(
        payload: String,
        lat: Double?,
        lon: Double?,
        cdlId: Long? = null,
    ): Respuesta {
        val body = JSONObject().apply {
            put("payload", payload)
            lat?.let { put("latitud", it) }
            lon?.let { put("longitud", it) }
            cdlId?.let { put("cdlId", it) }
        }
        return postJson("/maletas/validar", body)
    }

    /** Primer escaneo en el CDL: registra la maleta. */
    suspend fun registrarMaleta(
        codigo: String,
        cdlId: Long?,
        lat: Double,
        lon: Double,
        recintoCodigo: String?,
        descripcion: String? = null,
    ): Respuesta {
        val body = JSONObject().apply {
            put("payload", codigo)
            cdlId?.let { put("cdlId", it) }
            put("latitud", lat)
            put("longitud", lon)
            recintoCodigo?.trim()?.takeIf { it.isNotEmpty() }
                ?.let { put("recintoCodigo", it) }
            descripcion?.trim()?.takeIf { it.isNotEmpty() }?.let { put("descripcion", it) }
        }
        return postJson("/maletas/registrar", body)
    }

    suspend fun registrarEventoMaleta(
        codigo: String,
        tipo: String,
        lat: Double?,
        lon: Double?,
        recintoCodigo: String?,
        observaciones: String?,
        foto: File?,
        cdlId: Long? = null,
        transporte: String? = null,
        capturadoEn: Long? = null,
    ): Respuesta = withContext(Dispatchers.IO) {
        try {
            val builder = MultipartBody.Builder().setType(MultipartBody.FORM)
                .addFormDataPart("tipo", tipo)
            // Hora real del escaneo: si se hizo sin señal, llega más tarde.
            capturadoEn?.let { builder.addFormDataPart("capturadoEn", it.toString()) }
            lat?.let { builder.addFormDataPart("latitud", it.toString()) }
            lon?.let { builder.addFormDataPart("longitud", it.toString()) }
            recintoCodigo?.takeIf { it.isNotBlank() }
                ?.let { builder.addFormDataPart("recintoCodigo", it) }
            cdlId?.let { builder.addFormDataPart("cdlId", it.toString()) }
            transporte?.takeIf { it.isNotBlank() }
                ?.let { builder.addFormDataPart("transporte", it) }
            observaciones?.takeIf { it.isNotBlank() }
                ?.let { builder.addFormDataPart("observaciones", it) }
            if (foto != null && foto.exists()) {
                builder.addFormDataPart(
                    "foto",
                    foto.name,
                    foto.asRequestBody("image/jpeg".toMediaType()),
                )
            }
            val req = Request.Builder()
                .url("${base()}/maletas/$codigo/evento")
                .post(builder.build())
                .header("Accept", "application/json")
            autorizacion()?.let { req.header("Authorization", it) }
            client.newCall(req.build()).execute().use {
                Respuesta(it.code, it.body?.string() ?: "")
            }
        } catch (e: Exception) {
            Respuesta(0, "", e.message ?: "Sin conexión con el servidor")
        }
    }

    // ------------------------------------------------------------- catálogo

    /**
     * Ruta por carretera entre dos puntos (OSRM público). Si falla, la app
     * dibuja una línea recta de respaldo para no dejar al responsable sin guía.
     */
    suspend fun rutaPorCarretera(
        lat1: Double,
        lon1: Double,
        lat2: Double,
        lon2: Double,
    ): List<Pair<Double, Double>> =
        rutaPorPuntos(listOf(lat1 to lon1, lat2 to lon2))

    /** Ruta por carretera pasando por varios puntos en el orden indicado. */
    suspend fun rutaPorPuntos(
        puntos: List<Pair<Double, Double>>,
    ): List<Pair<Double, Double>> = withContext(Dispatchers.IO) {
        try {
            if (puntos.size < 2) return@withContext emptyList()
            val coords = puntos.joinToString(";") { "${it.second},${it.first}" }
            val url =
                "https://router.project-osrm.org/route/v1/driving/" +
                    "$coords?overview=full&geometries=geojson"
            val req = Request.Builder().url(url).header("Accept", "application/json").build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList()
                val j = JSONObject(resp.body?.string().orEmpty())
                val coords = j.optJSONArray("routes")
                    ?.optJSONObject(0)
                    ?.optJSONObject("geometry")
                    ?.optJSONArray("coordinates")
                    ?: return@use emptyList()
                buildList {
                    for (i in 0 until coords.length()) {
                        val c = coords.optJSONArray(i) ?: continue
                        add(c.optDouble(1) to c.optDouble(0))
                    }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun parseLugares(r: Respuesta): List<Lugar> {
        val arr = r.jsonArray() ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                add(
                    Lugar(
                        id = o.optLong("id"),
                        codigo = o.optString("codigo"),
                        nombre = o.optString("nombre"),
                        tipo = o.optString("tipo"),
                        latitud = o.optDoubleOrNull("latitud"),
                        longitud = o.optDoubleOrNull("longitud"),
                        circunscripcion = o.optIntOrNull("circunscripcion"),
                        municipio = o.textoOpcional("municipio"),
                        provincia = o.textoOpcional("provincia"),
                    ),
                )
            }
        }
    }

    private fun JSONObject.optDoubleOrNull(clave: String): Double? =
        if (isNull(clave)) null else optDouble(clave).takeIf { !it.isNaN() }

    private fun JSONObject.optIntOrNull(clave: String): Int? =
        if (isNull(clave)) null else optInt(clave)

    private fun JSONObject.textoOpcional(clave: String): String? =
        if (isNull(clave)) null else optString(clave).takeIf { it.isNotBlank() }
}
