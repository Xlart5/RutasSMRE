package smre.chofer.location

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.os.Looper
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow

data class LocationSample(
    val lat: Double,
    val lon: Double,
    val altitud: Double?,
    val velocidadKmh: Double,
    val precisionM: Double?,
    val ts: Long,
    /** Android marcó la ubicación como simulada (app de GPS falso). */
    val simulado: Boolean = false,
)

/**
 * GPS con Fused Location Provider, muestreo adaptativo (fase 6).
 *
 * El día de la elección hay ~1 400 notarios rastreados a la vez: un punto
 * cada 0,5 s por celular serían ~2 800 puntos/s para el servidor y agotaría
 * baterías. Por eso:
 * - En movimiento: un punto cada 4 s (≈45 m a 40 km/h, suficiente para el mapa).
 * - Detenido (más de 1 min): un punto cada 30 s, como señal de vida.
 * - Los puntos se envían por lotes cada ~10 s (TrackingService).
 */
class GpsTracker(private val context: Context) {

    private val fused: FusedLocationProviderClient =
        LocationServices.getFusedLocationProviderClient(context)

    private val _samples = MutableSharedFlow<LocationSample>(
        extraBufferCapacity = 64,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )
    val samples: SharedFlow<LocationSample> = _samples

    private var callback: LocationCallback? = null

    @Volatile
    var activo: Boolean = false
        private set

    @Volatile
    var modoAhorro: Boolean = false
        private set

    fun iniciar(): Boolean {
        if (activo) return true
        if (!tienePermiso()) return false

        val cb = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                result.locations.lastOrNull()?.let { loc ->
                    _samples.tryEmit(
                        LocationSample(
                            lat = loc.latitude,
                            lon = loc.longitude,
                            altitud = if (loc.hasAltitude()) loc.altitude else null,
                            velocidadKmh = if (loc.hasSpeed()) (loc.speed * 3.6).coerceAtLeast(0.0) else 0.0,
                            precisionM = if (loc.hasAccuracy()) loc.accuracy.toDouble() else null,
                            ts = if (loc.time > 0) loc.time else System.currentTimeMillis(),
                            simulado = esSimulada(loc),
                        ),
                    )
                }
            }
        }
        callback = cb
        return try {
            fused.requestLocationUpdates(
                solicitud(INTERVALO_MOVIMIENTO_MS),
                cb,
                Looper.getMainLooper(),
            )
            activo = true
            modoAhorro = false
            true
        } catch (_: SecurityException) {
            callback = null
            false
        } catch (_: Exception) {
            callback = null
            false
        }
    }

    /** Cambia dinámicamente entre 4 s (en movimiento) y 30 s (detenido). */
    fun cambiarModo(ahorro: Boolean) {
        val cb = callback ?: return
        if (!activo || modoAhorro == ahorro) return
        try {
            fused.requestLocationUpdates(
                solicitud(if (ahorro) INTERVALO_REPOSO_MS else INTERVALO_MOVIMIENTO_MS),
                cb,
                Looper.getMainLooper(),
            )
            modoAhorro = ahorro
        } catch (_: Exception) {
            // Si falla el cambio, se conserva la solicitud anterior.
        }
    }

    fun detener() {
        callback?.let {
            try {
                fused.removeLocationUpdates(it)
            } catch (_: Exception) {
                // sin actualizaciones activas
            }
        }
        callback = null
        activo = false
    }

    fun tienePermiso(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    private fun solicitud(intervaloMs: Long): LocationRequest =
        LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, intervaloMs)
            .setMinUpdateIntervalMillis(intervaloMs)
            .setMinUpdateDistanceMeters(0f)
            .setMaxUpdateDelayMillis(intervaloMs * 2)
            .setWaitForAccurateLocation(false)
            .build()

    companion object {
        const val INTERVALO_MOVIMIENTO_MS = 4_000L
        const val INTERVALO_REPOSO_MS = 30_000L
    }
}

/** Ubicación marcada como simulada por el sistema (opciones de desarrollador o app de GPS falso). */
private fun esSimulada(loc: android.location.Location): Boolean =
    if (android.os.Build.VERSION.SDK_INT >= 31) {
        loc.isMock
    } else {
        @Suppress("DEPRECATION")
        loc.isFromMockProvider
    }
