package smre.chofer.data

/**
 * Registro único del notario electoral dueño del dispositivo. `choferId` es el
 * identificador histórico del móvil (igual a notarios.chofer_id en el servidor).
 */
data class Registro(
    val imei: String,
    val imeiFuente: String,
    val nombre: String,
    val cargo: String,
    val carnet: String,
    val circunscripcion: Int,
    val municipio: String,
    val provincia: String,
    val choferId: String,
    val fingerprint: String,
    val creadoEn: Long,
    val servidorOk: Boolean = false,
    val nombres: String = "",
    val apellidos: String = "",
    val telefono: String = "",
    val correo: String = "",
    val domicilioDireccion: String = "",
    val domicilioLat: Double? = null,
    val domicilioLon: Double? = null,
    /** Código de un solo uso que entrega el TED (se guarda hasta que el alta llegue al servidor). */
    val codigoActivacion: String = "",
)

/** Punto GPS capturado y guardado en la cola local (offline-first). */
data class Punto(
    val id: String,
    val choferId: String,
    val rutaId: String?,
    val dispositivoId: String,
    val lat: Double,
    val lon: Double,
    val altitud: Double?,
    val velocidadKmh: Double,
    val precisionM: Double?,
    val bateria: Int?,
    val conectado: Boolean,
    val ts: Long,
    val enviado: Boolean,
    /** Ubicación simulada según Android: se envía para que el TED lo vea. */
    val simulado: Boolean = false,
)

/** Alerta local generada por el motor de reglas del teléfono. */
data class AlertaLocal(
    val id: String,
    val tipo: String,
    val severidad: String,
    val mensaje: String,
    val lat: Double?,
    val lon: Double?,
    val ts: Long,
    val enviada: Boolean,
    val leida: Boolean,
)

/** Recinto electoral o CDL con coordenadas para la geocerca de 300 m. */
data class Lugar(
    val id: Long,
    val codigo: String,
    val nombre: String,
    val tipo: String,
    val latitud: Double?,
    val longitud: Double?,
    val circunscripcion: Int? = null,
    val municipio: String? = null,
    val provincia: String? = null,
) {
    val titulo: String get() = "$codigo · $nombre"
}

/** Ruta al recinto electoral destino, con la traza por carretera si está disponible. */
data class RutaRecinto(
    val origenLat: Double,
    val origenLon: Double,
    val destinoLat: Double,
    val destinoLon: Double,
    val destinoCodigo: String,
    val destinoNombre: String,
    val municipio: String? = null,
    val provincia: String? = null,
    val via: List<Pair<Double, Double>> = emptyList(),
) {
    val titulo: String get() = "$destinoCodigo · $destinoNombre"
}

/** Ruta optimizada por zona: recintos de la zona y orden sugerido de entrega. */
data class RutaZona(
    val origenLat: Double,
    val origenLon: Double,
    val recintosZona: List<Lugar>,
    val paradas: List<Lugar>,
    val via: List<Pair<Double, Double>>,
    val municipio: String? = null,
    val provincia: String? = null,
    val origenTitulo: String = "Mi ubicación",
    val origenDetalle: String = "Inicio de la ruta asignada",
    /** Índice (en paradas) del recinto del notario, si está en la ruta. */
    val miParada: Int? = null,
)

/** Evento de trazabilidad de maleta pendiente de envío (offline). */
data class EventoMaleta(
    val id: String,
    val codigo: String,
    val tipo: String,
    val lat: Double?,
    val lon: Double?,
    val recinto: String?,
    val observaciones: String?,
    val fotoPath: String?,
    val ts: Long,
    val enviado: Boolean,
)

data class Stats(
    val total: Int = 0,
    val pendientes: Int = 0,
    val enviados: Int = 0,
    val alertas: Int = 0,
    val alertasSinLeer: Int = 0,
    val maletasPendientes: Int = 0,
)

object Catalogos {
    /** Cargo fijo: la app la usan los notarios electorales. */
    const val CARGO_NOTARIO = "Notario electoral"

    val cargos = listOf(
        "Chofer",
        "Supervisor de ruta",
        "Técnico de recinto",
        "Responsable de maletas",
        "Coordinador electoral",
        "Otro",
    )

    val tiposAlerta = listOf(
        "PARADA_PROLONGADA" to "Parada prolongada",
        "EXCESO_VELOCIDAD" to "Exceso de velocidad",
        "BATERIA_BAJA" to "Batería baja",
        "SENAL_DEBIL" to "Señal GPS débil",
        "SIN_CONEXION" to "Sin conexión",
        "SOS" to "Emergencia / SOS",
        "ESCANEO_RECHAZADO" to "Escaneo rechazado",
        "OBSERVACION" to "Observación",
    )

    fun etiquetaAlerta(tipo: String): String =
        tiposAlerta.firstOrNull { it.first == tipo }?.second ?: tipo

    val tiposEventoMaleta = listOf(
        "salida_cdl" to "Salida del CDL",
        "en_camino" to "En camino / en bus",
        "llegada_recinto" to "Llegada al recinto",
        "salida_recinto" to "Salida del recinto",
        "llegada_cdl" to "Llegada al CDL",
        "observacion" to "Observación",
    )

    val transportes = listOf(
        "bus" to "Bus",
        "vehiculo" to "Vehículo",
        "a_pie" to "A pie",
        "otro" to "Otro",
    )
}

/** Recinto asignado al notario, tal como lo devuelve GET /recintos/mi-recinto. */
data class RecintoAsignado(
    val id: Long,
    val codigo: String,
    val nombre: String,
    val municipio: String?,
    val estado: String,
    val latitud: Double?,
    val longitud: Double?,
)

data class CondicionRecinto(val clave: String, val texto: String)

data class MiRecinto(
    val recinto: RecintoAsignado?,
    val checklist: List<CondicionRecinto>,
    val radioMetros: Int,
    /** Última verificación de este notario: cumple y fecha ISO. */
    val ultimaCumple: Boolean?,
    val ultimaFecha: String?,
    /** Números de mesa (= maletas) asignados a este notario. */
    val misMesas: List<Int> = emptyList(),
)

/** Día del despliegue: el vehículo, la ruta y las maletas del notario. */
data class MaletaViaje(val mesa: Int, val codigo: String?, val estado: String?)

data class ParadaViaje(
    val orden: Int,
    val recinto: String,
    val municipio: String?,
    val esMia: Boolean,
    val etaMinutos: Int?,
    val notarios: Int?,
)

data class MiViaje(
    val notario: String,
    val recinto: String?,
    val placa: String?,
    val vehiculo: String?,
    val color: String?,
    val chofer: String?,
    val telefonoChofer: String?,
    val cdl: String?,
    val salidaProgramada: String?,
    val rutaEstado: String?,
    val paradas: List<ParadaViaje>,
    val maletas: List<MaletaViaje>,
    /** Las maletas de este notario: recibidas en su recinto y, sin código, las que le faltan. */
    val misMaletas: List<MaletaViaje> = emptyList(),
    val puedeIniciar: Boolean,
    val motivo: String?,
    val iniciado: Boolean,
)
