package smre.cdl.ui

import android.Manifest
import android.app.Application
import android.content.pm.PackageManager
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.Tasks
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import org.json.JSONObject
import smre.cdl.data.prefs.SesionCdl
import smre.cdl.data.prefs.SesionStore
import smre.cdl.data.remote.CdlApi
import smre.cdl.security.DeviceIdentity

data class EscaneoResultado(
    val codigo: String,
    val tipo: String,
    val estado: String,
    val mensaje: String,
    val exitoso: Boolean,
    val distanciaMetros: Int?,
    val hora: Long = System.currentTimeMillis(),
)

class CdlViewModel(app: Application) : AndroidViewModel(app) {

    private val store = SesionStore(app)
    private val api = CdlApi(store)

    private val _sesion = MutableStateFlow<SesionCdl?>(store.actual())
    val sesion: StateFlow<SesionCdl?> = _sesion

    private val _cargando = MutableStateFlow(false)
    val cargando: StateFlow<Boolean> = _cargando

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error

    private val _resultado = MutableStateFlow<EscaneoResultado?>(null)
    val resultado: StateFlow<EscaneoResultado?> = _resultado

    private val _historial = MutableStateFlow<List<EscaneoResultado>>(emptyList())
    val historial: StateFlow<List<EscaneoResultado>> = _historial

    private val _modo = MutableStateFlow("registro")
    val modo: StateFlow<String> = _modo

    fun seleccionarModo(valor: String) {
        _modo.value = valor
        _resultado.value = null
    }

    fun limpiarError() {
        _error.value = null
    }

    /** Ingreso con la credencial entregada por el administrador desde la web. */
    suspend fun acceder(codigo: String, servidor: String?) {
        _cargando.value = true
        _error.value = null
        try {
            if (!servidor.isNullOrBlank()) {
                store.servidor = servidor
            }
            val info = DeviceIdentity.leer(getApplication())
            val respuesta = api.registrar(
                codigo = codigo,
                dispositivoId = info.id,
                fingerprint = info.fingerprint,
                modelo = android.os.Build.MODEL,
            )
            if (!respuesta.ok) {
                // Si el dispositivo ya estaba vinculado, renovamos el token.
                val reingreso = api.acceso(info.id, info.fingerprint)
                if (!reingreso.ok) {
                    _error.value = respuesta.mensaje
                    return
                }
                val j = reingreso.json() ?: run {
                    _error.value = "Respuesta inválida del servidor"
                    return
                }
                val token = j.optString("token").takeIf { it.isNotBlank() } ?: run {
                    _error.value = "El servidor no devolvió un token"
                    return
                }
                _sesion.value = store.guardar(token, j.optJSONObject("operador") ?: JSONObject())
                return
            }
            val j = respuesta.json() ?: run {
                _error.value = "Respuesta inválida del servidor"
                return
            }
            val token = j.optString("token").takeIf { it.isNotBlank() } ?: run {
                _error.value = "El servidor no devolvió un token"
                return
            }
            _sesion.value = store.guardar(token, j.optJSONObject("operador") ?: JSONObject())
        } catch (e: Exception) {
            _error.value = e.message ?: "No se pudo conectar con el servidor"
        } finally {
            _cargando.value = false
        }
    }

    suspend fun cerrarSesion() {
        store.cerrar()
        _sesion.value = null
        _resultado.value = null
        _historial.value = emptyList()
    }

    private suspend fun ubicacionActual(): Pair<Double, Double>? {
        val ctx = getApplication<Application>()
        val permiso = ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.ACCESS_FINE_LOCATION,
        ) == PackageManager.PERMISSION_GRANTED
        if (!permiso) return null
        return try {
            val cliente = LocationServices.getFusedLocationProviderClient(ctx)
            var punto = withContext(Dispatchers.IO) { Tasks.await(cliente.lastLocation) }
            if (punto == null) {
                val solicitud = CurrentLocationRequest.Builder()
                    .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
                    .setMaxUpdateAgeMillis(0)
                    .build()
                punto = withContext(Dispatchers.IO) {
                    Tasks.await(cliente.getCurrentLocation(solicitud, null))
                }
            }
            if (punto != null && punto.latitude.isFinite() && punto.longitude.isFinite()) {
                punto.latitude to punto.longitude
            } else null
        } catch (e: Exception) {
            Log.e("CdlViewModel", "Ubicación no disponible: ${e.message}")
            null
        }
    }

    /** Escanea una maleta en la fase seleccionada (armado o despacho). */
    suspend fun escanear(payload: String) {
        _cargando.value = true
        _error.value = null
        _resultado.value = null
        try {
            val pos = ubicacionActual()
            if (pos == null) {
                _error.value = "Active el GPS y conceda permiso de ubicación. La geocerca del CDL es obligatoria."
                return
            }
            val r = api.escanear(
                modo = _modo.value,
                payload = payload,
                latitud = pos.first,
                longitud = pos.second,
            )
            val j = r.json()
            if (!r.ok || j == null) {
                val mensaje = r.mensaje
                _resultado.value = EscaneoResultado(
                    codigo = payload,
                    tipo = "error",
                    estado = "",
                    mensaje = mensaje,
                    exitoso = false,
                    distanciaMetros = null,
                )
                _historial.value = listOf(_resultado.value!!) + _historial.value
                return
            }
            val mensaje = j.optString("mensaje").ifBlank { "Escaneo registrado" }
            val exitoso = j.optBoolean("exitoso", true) && !j.has("message")
            val resultado = EscaneoResultado(
                codigo = j.optString("codigo").ifBlank { payload },
                tipo = j.optString("tipoEscaneo").ifBlank { j.optString("tipo") },
                estado = j.optString("estado"),
                mensaje = mensaje,
                exitoso = exitoso,
                distanciaMetros = j.opt("distanciaMetros")?.let {
                    when (it) {
                        is Number -> it.toDouble().roundToInt()
                        is String -> it.toDoubleOrNull()?.roundToInt()
                        else -> null
                    }
                },
            )
            _resultado.value = resultado
            _historial.value = listOf(resultado) + _historial.value.take(29)
        } catch (e: Exception) {
            _error.value = e.message ?: "No se pudo registrar el escaneo"
        } finally {
            _cargando.value = false
        }
    }
}

private fun Double.roundToInt(): Int = kotlin.math.round(this).toInt()
