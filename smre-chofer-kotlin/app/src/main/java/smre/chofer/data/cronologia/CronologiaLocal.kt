package smre.chofer.data.cronologia

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import smre.chofer.data.Lugar
import smre.chofer.data.cronologia.Cronologia.Parada
import smre.chofer.data.cronologia.Cronologia.PuntoCrono
import smre.chofer.data.local.DbHelper
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Zona horaria de la cronología (Bolivia, UTC−4), igual que el servidor. */
val ZONA_BOLIVIA: ZoneId = ZoneId.of("America/La_Paz")

fun hoyBolivia(): LocalDate = LocalDate.now(ZONA_BOLIVIA)

data class EventoCrono(
    val ts: Long,
    val texto: String,
    val referencia: String?,
    /** Índice del segmento al que pertenece (el más cercano en el tiempo). */
    val segmento: Int?,
)

data class DiaCronologia(
    val fecha: LocalDate,
    val puntosGps: Int,
    val resumen: Cronologia.Resumen,
    val segmentos: List<Cronologia.Segmento>,
    /** Nombre del lugar de cada parada (por índice de segmento), si se conoce. */
    val lugares: Map<Int, String>,
    val eventos: List<EventoCrono>,
    /** Recorrido simplificado para el mapa y la reproducción. */
    val recorrido: List<PuntoCrono>,
)

private val TEXTO_EVENTO = mapOf(
    "salida_cdl" to "Recibió la maleta en el CDL",
    "en_camino" to "Subió la maleta al vehículo",
    "llegada_recinto" to "Entregó la maleta en el recinto",
    "salida_recinto" to "Recogió la maleta del recinto",
    "llegada_cdl" to "Devolvió la maleta al CDL",
    "observacion" to "Observación sobre la maleta",
    "registro" to "Maleta registrada",
)

/**
 * Cronología armada SOLO con lo guardado en el celular (puntos GPS de los
 * últimos 7 días y eventos de maletas registrados aquí): funciona sin señal.
 */
class CronologiaLocal(private val db: DbHelper) {

    /** Días (hora de Bolivia) con puntos guardados, del más reciente al más antiguo. */
    suspend fun dias(): List<LocalDate> = withContext(Dispatchers.IO) {
        val (min, max) = db.rangoPuntos() ?: return@withContext emptyList()
        val primero = Instant.ofEpochMilli(min).atZone(ZONA_BOLIVIA).toLocalDate()
        val ultimo = Instant.ofEpochMilli(max).atZone(ZONA_BOLIVIA).toLocalDate()
        generateSequence(ultimo) { it.minusDays(1) }
            .takeWhile { !it.isBefore(primero) }
            .take(31)
            .toList()
    }

    suspend fun dia(fecha: LocalDate, lugaresConocidos: List<Lugar>): DiaCronologia = withContext(Dispatchers.Default) {
        val desde = fecha.atStartOfDay(ZONA_BOLIVIA).toInstant().toEpochMilli()
        val hasta = fecha.plusDays(1).atStartOfDay(ZONA_BOLIVIA).toInstant().toEpochMilli()
        val crudos = db.puntosEntre(desde, hasta)
        val (puntos, segmentos) = Cronologia.segmentar(
            crudos.map { PuntoCrono(it.lat, it.lon, it.ts, it.velocidadKmh, it.precisionM) },
        )

        val conCoordenadas = lugaresConocidos.filter { it.latitud != null && it.longitud != null }
        val lugares = buildMap {
            segmentos.forEachIndexed { i, s ->
                if (s !is Parada) return@forEachIndexed
                val cerca = conCoordenadas.minByOrNull { Cronologia.metros(s.lat, s.lon, it.latitud!!, it.longitud!!) }
                if (cerca != null && Cronologia.metros(s.lat, s.lon, cerca.latitud!!, cerca.longitud!!) <= 200) {
                    put(i, cerca.nombre)
                }
            }
        }

        val eventos = db.maletasEntre(desde, hasta).map { (codigo, tipo, ts) ->
            EventoCrono(ts, TEXTO_EVENTO[tipo] ?: tipo, codigo, segmentoDe(ts, segmentos))
        }

        DiaCronologia(
            fecha = fecha,
            puntosGps = puntos.size,
            resumen = Cronologia.resumir(segmentos),
            segmentos = segmentos,
            lugares = lugares,
            eventos = eventos,
            recorrido = Cronologia.simplificar(puntos, 8.0),
        )
    }

    private fun segmentoDe(ts: Long, segmentos: List<Cronologia.Segmento>): Int? {
        if (segmentos.isEmpty()) return null
        return segmentos.indices.minBy { i ->
            val s = segmentos[i]
            when {
                ts < s.inicio -> s.inicio - ts
                ts > s.fin -> ts - s.fin
                else -> 0L
            }
        }
    }
}
