package smre.chofer.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import smre.chofer.MainActivity
import smre.chofer.R
import smre.chofer.data.Punto
import smre.chofer.data.Registro
import smre.chofer.di.ServiceLocator
import smre.chofer.location.GpsTracker
import smre.chofer.location.LocationSample
import smre.chofer.security.DeviceIdentity
import smre.chofer.util.GeoUtils
import java.util.UUID
import kotlin.math.abs

data class TrackingState(
    val activo: Boolean = false,
    val iniciadoEn: Long? = null,
    val capturados: Int = 0,
    val pendientes: Int = 0,
    val enviados: Int = 0,
    val distanciaKm: Double = 0.0,
    val ultima: Punto? = null,
    val bateria: Int? = null,
    val ahorro: Boolean = false,
    val tokenOk: Boolean = false,
    val sincronizando: Boolean = false,
    val error: String? = null,
)

/**
 * Servicio en primer plano que captura GPS de alta precisión, persiste cada
 * punto en SQLite y sincroniza por lotes con la API. Genera alertas locales
 * (parada, velocidad, batería, señal, desconexión) que complementan el motor
 * de alertas del backend.
 */
class TrackingService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private lateinit var tracker: GpsTracker
    private lateinit var db: smre.chofer.data.local.DbHelper
    private lateinit var store: smre.chofer.data.prefs.RegistroStore
    private lateinit var repo: smre.chofer.data.repo.SmreRepository

    private var jobMuestras: Job? = null
    private var jobSync: Job? = null
    private var jobNotif: Job? = null
    private var wakeLock: PowerManager.WakeLock? = null

    private var inicioParada = 0L
    private var ultimaParadaAlerta = 0L
    private var ultimaVelocidadAlerta = 0L
    private var ultimaBateriaAlerta = 0L
    private var ultimaSenalAlerta = 0L
    private var ultimaConexionAlerta = 0L
    private var ultimoEnvio = 0L
    private var ultimoPunto: Punto? = null
    private var inicioMovimiento = 0L

    override fun onCreate() {
        super.onCreate()
        tracker = GpsTracker(this)
        db = ServiceLocator.db
        store = ServiceLocator.store
        repo = ServiceLocator.repo
        crearCanal()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            detenerRastreo()
            return START_NOT_STICKY
        }
        iniciarRastreo()
        return START_STICKY
    }

    private fun iniciarRastreo() {
        if (!publicarNotificacion("Iniciando rastreo de alta precisión…")) return
        if (jobMuestras?.isActive == true) return

        adquirirWakeLock()
        jobMuestras = scope.launch {
            val reg = store.registroActual()
            if (reg == null) {
                _state.update { it.copy(error = "No hay un dispositivo registrado.") }
                detenerRastreo()
                return@launch
            }
            if (!tracker.tienePermiso()) {
                _state.update { it.copy(error = "Permiso de ubicación denegado.") }
                detenerRastreo()
                return@launch
            }

            val pendientes = db.contarPendientes()
            val total = db.contarTotal()
            _state.update {
                it.copy(
                    activo = true,
                    iniciadoEn = System.currentTimeMillis(),
                    pendientes = pendientes,
                    enviados = total - pendientes,
                    bateria = bateria(),
                    error = null,
                )
            }

            val token = repo.asegurarToken(reg)
            _state.update {
                it.copy(tokenOk = token is smre.chofer.data.repo.TokenResult.Ok)
            }

            if (!tracker.iniciar()) {
                _state.update { it.copy(error = "No se pudo iniciar el GPS del dispositivo.") }
                detenerRastreo()
                return@launch
            }

            jobSync = launch {
                while (isActive) {
                    delay(30_000)
                    sincronizar()
                }
            }
            jobNotif = launch {
                while (isActive) {
                    delay(10_000)
                    actualizarNotificacion()
                }
            }

            tracker.samples.collect { muestra -> procesar(reg, muestra) }
        }
    }

    private suspend fun procesar(reg: Registro, muestra: LocationSample) {
        val ahora = System.currentTimeMillis()
        val bat = bateria()
        val online = hayRed()
        val punto = Punto(
            id = UUID.randomUUID().toString(),
            choferId = reg.choferId,
            rutaId = DeviceIdentity.rutaId(reg.circunscripcion, reg.municipio),
            dispositivoId = DeviceIdentity.hashDispositivo(reg.imei),
            lat = muestra.lat,
            lon = muestra.lon,
            altitud = muestra.altitud,
            velocidadKmh = muestra.velocidadKmh,
            precisionM = muestra.precisionM,
            bateria = bat,
            conectado = online,
            ts = if (muestra.ts > 0) muestra.ts else ahora,
            enviado = false,
            simulado = muestra.simulado,
        )
        db.insertarPunto(punto)

        val anterior = ultimoPunto
        val delta = if (anterior != null) {
            GeoUtils.distanciaM(anterior.lat, anterior.lon, punto.lat, punto.lon)
        } else {
            0.0
        }
        val deltaValido = delta in 2.0..500.0
        ultimoPunto = punto

        val pend = db.contarPendientes()
        val total = db.contarTotal()
        _state.update {
            it.copy(
                capturados = it.capturados + 1,
                pendientes = pend,
                enviados = total - pend,
                ultima = punto,
                bateria = bat,
                error = null,
                distanciaKm = it.distanciaKm + if (deltaValido) delta / 1000.0 else 0.0,
            )
        }

        evaluarAlertas(punto, ahora)

        // Muestreo adaptativo: 30 s detenido, 4 s en movimiento.
        if (punto.velocidadKmh < 1.0) {
            if (inicioMovimiento == 0L) inicioMovimiento = ahora
            if (ahora - inicioMovimiento > 60_000 && !tracker.modoAhorro) {
                tracker.cambiarModo(true)
                _state.update { it.copy(ahorro = true) }
            }
        } else {
            inicioMovimiento = 0L
            if (tracker.modoAhorro) {
                tracker.cambiarModo(false)
                _state.update { it.copy(ahorro = false) }
            }
        }

        if (ahora - ultimoEnvio > 10_000) {
            ultimoEnvio = ahora
            sincronizar()
        }
    }

    private suspend fun evaluarAlertas(p: Punto, ahora: Long) {
        // Parada prolongada (> 5 min) con cooldown de 10 min.
        if (p.velocidadKmh < 1.0) {
            if (inicioParada == 0L) inicioParada = ahora
            if (ahora - inicioParada > 5 * 60_000 && ahora - ultimaParadaAlerta > 10 * 60_000) {
                repo.crearAlerta(
                    tipo = "PARADA_PROLONGADA",
                    mensaje = "El vehículo lleva más de 5 minutos detenido.",
                    severidad = "media",
                    lat = p.lat,
                    lon = p.lon,
                )
                ultimaParadaAlerta = ahora
                inicioParada = ahora
            }
        } else {
            inicioParada = 0L
        }

        if (p.velocidadKmh > 80.0 && ahora - ultimaVelocidadAlerta > 10 * 60_000) {
            repo.crearAlerta(
                tipo = "EXCESO_VELOCIDAD",
                mensaje = "Velocidad registrada: ${p.velocidadKmh.toInt()} km/h.",
                severidad = "alta",
                lat = p.lat,
                lon = p.lon,
            )
            ultimaVelocidadAlerta = ahora
        }

        val bat = p.bateria
        if (bat != null && bat <= 15 && ahora - ultimaBateriaAlerta > 30 * 60_000) {
            repo.crearAlerta(
                tipo = "BATERIA_BAJA",
                mensaje = "Batería del dispositivo al $bat %. Conecte el cargador.",
                severidad = "alta",
                lat = p.lat,
                lon = p.lon,
            )
            ultimaBateriaAlerta = ahora
        }

        val prec = p.precisionM
        if (prec != null && prec > 50 && ahora - ultimaSenalAlerta > 15 * 60_000) {
            repo.crearAlerta(
                tipo = "SENAL_DEBIL",
                mensaje = "Precisión GPS baja (±${prec.toInt()} m).",
                severidad = "baja",
                lat = p.lat,
                lon = p.lon,
            )
            ultimaSenalAlerta = ahora
        }

        if (!p.conectado && ahora - ultimaConexionAlerta > 15 * 60_000) {
            repo.crearAlerta(
                tipo = "SIN_CONEXION",
                mensaje = "Sin datos móviles. Los puntos se guardan y se enviarán al reconectar.",
                severidad = "media",
                lat = p.lat,
                lon = p.lon,
            )
            ultimaConexionAlerta = ahora
        }
    }

    private fun sincronizar() {
        if (_state.value.sincronizando) return
        scope.launch {
            _state.update { it.copy(sincronizando = true) }
            try {
                repo.enviarPendientes()
                // Las alertas viajan al panel aunque el rastreo esté detenido:
                // son las que el TED necesita ver primero.
                repo.enviarAlertasPendientes()
            } finally {
                val pend = db.contarPendientes()
                val total = db.contarTotal()
                _state.update {
                    it.copy(sincronizando = false, pendientes = pend, enviados = total - pend)
                }
                actualizarNotificacion()
            }
        }
    }

    private fun bateria(): Int? {
        val bm = getSystemService(BatteryManager::class.java) ?: return null
        val pct = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        return pct.takeIf { it in 0..100 }
    }

    private fun hayRed(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java) ?: return false
        return cm.activeNetwork != null
    }

    private fun detenerRastreo() {
        jobMuestras?.cancel()
        jobSync?.cancel()
        jobNotif?.cancel()
        jobMuestras = null
        tracker.detener()
        liberarWakeLock()
        _state.update { it.copy(activo = false, sincronizando = false) }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        jobMuestras?.cancel()
        jobSync?.cancel()
        jobNotif?.cancel()
        tracker.detener()
        liberarWakeLock()
        _state.update { it.copy(activo = false, sincronizando = false) }
        scope.cancel()
        super.onDestroy()
    }

    // -------------------------------------------------------- notificaciones

    private fun crearCanal() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val canal = NotificationChannel(
            CANAL,
            "Rastreo electoral (TED)",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Estado del rastreo GPS y de la cola de sincronización"
            setShowBadge(false)
        }
        manager.createNotificationChannel(canal)
    }

    private fun publicarNotificacion(texto: String): Boolean {
        val tipo = if (Build.VERSION.SDK_INT >= 29) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        } else {
            0
        }
        return try {
            ServiceCompat.startForeground(this, NOTIF_ID, construirNotificacion(texto), tipo)
            true
        } catch (e: Exception) {
            _state.update {
                it.copy(
                    activo = false,
                    error = "Android no permitió iniciar el rastreo en segundo plano. " +
                        "Verifique el permiso de ubicación.",
                )
            }
            stopSelf()
            false
        }
    }

    private fun actualizarNotificacion() {
        val s = _state.value
        val texto = "${s.capturados} puntos · ${s.pendientes} pendientes · " +
            "${String.format("%.2f", s.distanciaKm)} km"
        val manager = getSystemService(NotificationManager::class.java) ?: return
        manager.notify(NOTIF_ID, construirNotificacion(texto))
    }

    private fun construirNotificacion(texto: String): Notification {
        val abrir = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val detener = PendingIntent.getService(
            this,
            1,
            Intent(this, TrackingService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CANAL)
            .setSmallIcon(R.drawable.ic_stat_smre)
            .setContentTitle("SMRE")
            .setContentText(texto)
            .setContentIntent(abrir)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .addAction(R.drawable.ic_stat_smre, "Detener", detener)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    // -------------------------------------------------------------- wakelock

    private fun adquirirWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(PowerManager::class.java) ?: return
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SMRE:rastreo").apply {
            setReferenceCounted(false)
            acquire(12L * 60 * 60 * 1000)
        }
    }

    private fun liberarWakeLock() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    companion object {
        const val ACTION_START = "smre.chofer.START_TRACKING"
        const val ACTION_STOP = "smre.chofer.STOP_TRACKING"
        private const val CANAL = "rastreo_smre"
        private const val NOTIF_ID = 2026

        private val _state = MutableStateFlow(TrackingState())
        val state: StateFlow<TrackingState> = _state.asStateFlow()

        fun iniciar(context: Context) {
            val i = Intent(context, TrackingService::class.java).setAction(ACTION_START)
            ContextCompat.startForegroundService(context, i)
        }

        fun detener(context: Context) {
            val i = Intent(context, TrackingService::class.java).setAction(ACTION_STOP)
            context.startService(i)
        }
    }
}
