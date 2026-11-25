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
)

/**
 * GPS de máxima precisión con Fused Location Provider.
 *
 * - Movimiento: actualizaciones cada 500 ms con PRIORITY_HIGH_ACCURACY.
 * - Detenido: cada 3 s (ahorro de batería), sin perder el hilo del recorrido.
 * - Sin desplazamiento mínimo: se conserva cada ajuste del receptor.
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

    /** Cambia dinámicamente entre 500 ms (en movimiento) y 3 s (detenido). */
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
        const val INTERVALO_MOVIMIENTO_MS = 500L
        const val INTERVALO_REPOSO_MS = 3_000L
    }
}
