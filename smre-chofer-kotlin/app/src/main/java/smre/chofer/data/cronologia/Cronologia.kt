package smre.chofer.data.cronologia

import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Cronología de un día: convierte los puntos GPS guardados en el celular en
 * PARADAS y TRAYECTOS, sin conexión. Es la misma lógica que el servidor
 * (smre-backend/api/src/timeline/segmentar.ts): si cambia una, cambiar la otra.
 *
 * Parada: el celular permanece dentro de [Opciones.radioM] metros durante al
 * menos [Opciones.minParadaMin] minutos. Todo lo que queda entre dos paradas
 * es un trayecto.
 */
object Cronologia {

    data class PuntoCrono(
        val lat: Double,
        val lon: Double,
        /** Milisegundos epoch. */
        val ts: Long,
        val velocidadKmh: Double? = null,
        val precisionM: Double? = null,
    )

    data class Opciones(
        val radioM: Double = 75.0,
        val minParadaMin: Double = 4.0,
        /** Se descartan puntos con peor precisión que esta (m). */
        val precisionMaxM: Double = 100.0,
        /** Saltos más rápidos que esto se consideran error de GPS (km/h). */
        val velocidadMaxKmh: Double = 200.0,
    )

    sealed interface Segmento {
        val inicio: Long
        val fin: Long
    }

    data class Parada(
        override val inicio: Long,
        override val fin: Long,
        val lat: Double,
        val lon: Double,
        val puntos: Int,
    ) : Segmento

    data class Trayecto(
        override val inicio: Long,
        override val fin: Long,
        val distanciaKm: Double,
        val velocidadMaxKmh: Int,
        val velocidadPromKmh: Int,
        val enVehiculo: Boolean,
        /** Índices [desde, hasta] en la lista de puntos depurados. */
        val desde: Int,
        val hasta: Int,
    ) : Segmento

    data class Resultado(val puntos: List<PuntoCrono>, val segmentos: List<Segmento>)

    data class Resumen(
        val distanciaKm: Double,
        val enMovimientoMin: Long,
        val detenidoMin: Long,
        val paradas: Int,
        val trayectos: Int,
    )

    fun metros(aLat: Double, aLon: Double, bLat: Double, bLon: Double): Double {
        val rad = Math.PI / 180
        val dLat = (bLat - aLat) * rad
        val dLon = (bLon - aLon) * rad
        val h = sin(dLat / 2).let { it * it } +
            cos(aLat * rad) * cos(bLat * rad) * sin(dLon / 2).let { it * it }
        return 2 * 6_371_000 * asin(sqrt(h))
    }

    private fun metros(a: PuntoCrono, b: PuntoCrono) = metros(a.lat, a.lon, b.lat, b.lon)

    /** Quita puntos imprecisos, repetidos y saltos imposibles; ordena por tiempo. */
    fun depurar(puntos: List<PuntoCrono>, op: Opciones = Opciones()): List<PuntoCrono> {
        val orden = puntos
            .filter { it.lat.isFinite() && it.lon.isFinite() && (it.precisionM == null || it.precisionM <= op.precisionMaxM) }
            .sortedBy { it.ts }
        val salida = ArrayList<PuntoCrono>(orden.size)
        for (p in orden) {
            val prev = salida.lastOrNull()
            if (prev != null) {
                if (p.ts == prev.ts) continue
                val horas = (p.ts - prev.ts) / 3_600_000.0
                if (metros(prev, p) / 1000 / horas > op.velocidadMaxKmh) continue
            }
            salida.add(p)
        }
        return salida
    }

    fun segmentar(entrada: List<PuntoCrono>, op: Opciones = Opciones()): Resultado {
        val puntos = depurar(entrada, op)
        val minMs = (op.minParadaMin * 60_000).roundToLong()
        data class Grupo(val i: Int, val j: Int, val lat: Double, val lon: Double)
        val grupos = mutableListOf<Grupo>()

        var i = 0
        while (i < puntos.size) {
            var lat = puntos[i].lat
            var lon = puntos[i].lon
            var n = 1
            var j = i
            while (j + 1 < puntos.size && metros(lat, lon, puntos[j + 1].lat, puntos[j + 1].lon) <= op.radioM) {
                j++
                n++
                lat += (puntos[j].lat - lat) / n
                lon += (puntos[j].lon - lon) / n
            }
            if (puntos[j].ts - puntos[i].ts >= minMs) {
                grupos.add(Grupo(i, j, lat, lon))
                i = j + 1
            } else {
                i++
            }
        }

        val segmentos = mutableListOf<Segmento>()
        fun trayecto(desde: Int, hasta: Int) {
            if (hasta <= desde) return
            var dist = 0.0
            var vmax = 0.0
            for (k in desde + 1..hasta) {
                val d = metros(puntos[k - 1], puntos[k])
                dist += d
                val h = (puntos[k].ts - puntos[k - 1].ts) / 3_600_000.0
                vmax = maxOf(vmax, puntos[k].velocidadKmh ?: if (h > 0) d / 1000 / h else 0.0)
            }
            val horas = (puntos[hasta].ts - puntos[desde].ts) / 3_600_000.0
            val prom = if (horas > 0) dist / 1000 / horas else 0.0
            segmentos.add(
                Trayecto(
                    inicio = puntos[desde].ts,
                    fin = puntos[hasta].ts,
                    distanciaKm = (dist / 100).roundToInt() / 10.0,
                    velocidadMaxKmh = vmax.roundToInt(),
                    velocidadPromKmh = prom.roundToInt(),
                    enVehiculo = vmax > 12,
                    desde = desde,
                    hasta = hasta,
                ),
            )
        }

        var cursor = 0
        for (g in grupos) {
            // El trayecto empieza en el último punto de la parada anterior y
            // termina en el primero de esta, para que la línea quede continua.
            trayecto(cursor, g.i)
            segmentos.add(Parada(puntos[g.i].ts, puntos[g.j].ts, g.lat, g.lon, g.j - g.i + 1))
            cursor = g.j
        }
        trayecto(cursor, puntos.size - 1)
        return Resultado(puntos, segmentos)
    }

    fun resumir(segmentos: List<Segmento>): Resumen {
        val tray = segmentos.filterIsInstance<Trayecto>()
        val par = segmentos.filterIsInstance<Parada>()
        return Resumen(
            distanciaKm = (tray.sumOf { it.distanciaKm } * 10).roundToInt() / 10.0,
            enMovimientoMin = (tray.sumOf { it.fin - it.inicio } / 60_000.0).roundToLong(),
            detenidoMin = (par.sumOf { it.fin - it.inicio } / 60_000.0).roundToLong(),
            paradas = par.size,
            trayectos = tray.size,
        )
    }

    /** Douglas-Peucker (en metros, proyección local) conservando el tiempo de cada punto. */
    fun simplificar(puntos: List<PuntoCrono>, toleranciaM: Double = 10.0): List<PuntoCrono> {
        if (puntos.size <= 2) return puntos.toList()
        val lat0 = Math.toRadians(puntos[0].lat)
        val x = DoubleArray(puntos.size) { puntos[it].lon * 111_320 * cos(lat0) }
        val y = DoubleArray(puntos.size) { puntos[it].lat * 110_574 }
        val conservar = BooleanArray(puntos.size)
        conservar[0] = true
        conservar[puntos.size - 1] = true
        val pila = ArrayDeque<Pair<Int, Int>>()
        pila.addLast(0 to puntos.size - 1)
        while (pila.isNotEmpty()) {
            val (a, b) = pila.removeLast()
            val dx = x[b] - x[a]
            val dy = y[b] - y[a]
            val largo = hypot(dx, dy).takeIf { it > 0 } ?: 1.0
            var maxD = 0.0
            var idx = -1
            for (k in a + 1 until b) {
                val d = abs(dy * x[k] - dx * y[k] + x[b] * y[a] - y[b] * x[a]) / largo
                if (d > maxD) {
                    maxD = d
                    idx = k
                }
            }
            if (idx >= 0 && maxD > toleranciaM) {
                conservar[idx] = true
                pila.addLast(a to idx)
                pila.addLast(idx to b)
            }
        }
        return puntos.filterIndexed { k, _ -> conservar[k] }
    }

    /** Posición interpolada en el instante [ts] y el índice del último punto anterior. */
    data class Posicion(val lat: Double, val lon: Double, val hasta: Int)

    fun posicionEn(recorrido: List<PuntoCrono>, ts: Long): Posicion? {
        if (recorrido.isEmpty()) return null
        if (ts <= recorrido.first().ts) return Posicion(recorrido.first().lat, recorrido.first().lon, 0)
        if (ts >= recorrido.last().ts) return Posicion(recorrido.last().lat, recorrido.last().lon, recorrido.size - 1)
        // Búsqueda binaria del último punto con ts <= instante.
        var lo = 0
        var hi = recorrido.size - 1
        while (lo < hi) {
            val mid = (lo + hi + 1) / 2
            if (recorrido[mid].ts <= ts) lo = mid else hi = mid - 1
        }
        val a = recorrido[lo]
        val b = recorrido[minOf(lo + 1, recorrido.size - 1)]
        val f = if (b.ts > a.ts) (ts - a.ts).toDouble() / (b.ts - a.ts) else 0.0
        return Posicion(a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f, lo)
    }
}
