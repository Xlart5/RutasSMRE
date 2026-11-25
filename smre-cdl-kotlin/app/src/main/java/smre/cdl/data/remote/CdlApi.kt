package smre.cdl.data.remote

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import smre.cdl.BuildConfig
import smre.cdl.data.prefs.SesionStore
import java.util.concurrent.TimeUnit

data class RespuestaApi(
    val ok: Boolean,
    val code: Int,
    val cuerpo: String,
) {
    fun json(): JSONObject? = try {
        JSONObject(cuerpo)
    } catch (_: Exception) {
        null
    }

    val mensaje: String
        get() = json()?.let { j ->
            j.optString("message").takeIf { it.isNotBlank() }
                ?: j.optString("error").takeIf { it.isNotBlank() }
        } ?: cuerpo.takeIf { it.isNotBlank() } ?: "Sin respuesta del servidor"
}

/** Cliente HTTP de la app de operadores de CDL. */
class CdlApi(private val store: SesionStore) {

    private val tipoJson = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    private suspend fun base(): String {
        val valor = store.servidor.ifBlank { BuildConfig.API_BASE_URL }.trim().trimEnd('/')
        return if (valor.startsWith("http://") || valor.startsWith("https://")) valor else "http://$valor"
    }

    private suspend fun llamar(
        path: String,
        body: JSONObject,
        auth: Boolean = true,
    ): RespuestaApi = withContext(Dispatchers.IO) {
        try {
            val builder = Request.Builder()
                .url("${base()}$path")
                .post(body.toString().toRequestBody(tipoJson))
                .header("Accept", "application/json")
            if (auth) store.actual()?.token?.let { builder.header("Authorization", "Bearer $it") }
            client.newCall(builder.build()).execute().use {
                RespuestaApi(it.isSuccessful, it.code, it.body?.string().orEmpty())
            }
        } catch (e: Exception) {
            Log.e("CdlApi", "Error en $path: ${e.message}")
            RespuestaApi(false, 0, e.message ?: "Sin conexión con el servidor")
        }
    }

    private suspend fun obtener(path: String, auth: Boolean = true): RespuestaApi =
        withContext(Dispatchers.IO) {
            try {
                val builder = Request.Builder()
                    .url("${base()}$path")
                    .get()
                    .header("Accept", "application/json")
                if (auth) store.actual()?.token?.let { builder.header("Authorization", "Bearer $it") }
                client.newCall(builder.build()).execute().use {
                    RespuestaApi(it.isSuccessful, it.code, it.body?.string().orEmpty())
                }
            } catch (e: Exception) {
                Log.e("CdlApi", "Error en $path: ${e.message}")
                RespuestaApi(false, 0, e.message ?: "Sin conexión con el servidor")
            }
        }

    suspend fun registrar(
        codigo: String,
        dispositivoId: String,
        fingerprint: String,
        modelo: String,
    ) = llamar(
        "/cdl/registrar",
        JSONObject().apply {
            put("codigoAcceso", codigo.trim().uppercase())
            put("dispositivoId", dispositivoId)
            put("fingerprint", fingerprint)
            put("modelo", modelo)
        },
        auth = false,
    )

    suspend fun acceso(dispositivoId: String, fingerprint: String) = llamar(
        "/cdl/acceso",
        JSONObject().apply {
            put("dispositivoId", dispositivoId)
            put("fingerprint", fingerprint)
        },
        auth = false,
    )

    suspend fun sesion() = obtener("/cdl/sesion")

    suspend fun escanear(
        modo: String,
        payload: String,
        latitud: Double,
        longitud: Double,
    ) = llamar(
        "/cdl/escanear",
        JSONObject().apply {
            put("modo", modo)
            put("payload", payload.trim())
            put("latitud", latitud)
            put("longitud", longitud)
        },
    )

    suspend fun cdls() = obtener("/maletas/cdl")
}
