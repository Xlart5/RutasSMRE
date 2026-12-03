package smre.chofer.data.cronologia

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import smre.chofer.data.cronologia.Cronologia.Parada
import smre.chofer.data.cronologia.Cronologia.PuntoCrono
import smre.chofer.data.cronologia.Cronologia.Trayecto
import kotlin.math.abs
import kotlin.random.Random

/** Mismos casos que smre-backend/api/test/cronologia.test.mjs. */
class CronologiaTest {
    private val t0 = 1_796_464_800_000L // 2026-12-05 06:00 (Bolivia)
    private val cdl = -17.3340774 to -66.2307009
    private val recinto = -17.39 to -66.16
    private val azar = Random(7)

    private fun dia(): List<PuntoCrono> {
        val p = mutableListOf<PuntoCrono>()
        var t = t0
        fun quieto(lugar: Pair<Double, Double>, minutos: Int) {
            repeat(minutos * 2) {
                p.add(
                    PuntoCrono(
                        lugar.first + (azar.nextDouble() - 0.5) * 0.0002,
                        lugar.second + (azar.nextDouble() - 0.5) * 0.0002,
                        t, 0.0, 8.0,
                    ),
                )
                t += 30_000
            }
        }
        fun viaje(a: Pair<Double, Double>, b: Pair<Double, Double>, minutos: Int) {
            for (s in 0..minutos * 15) {
                val f = s.toDouble() / (minutos * 15)
                p.add(PuntoCrono(a.first + (b.first - a.first) * f, a.second + (b.second - a.second) * f, t, 40.0, 6.0))
                t += 4_000
            }
        }
        quieto(cdl, 20)
        viaje(cdl, recinto, 30)
        quieto(recinto, 40)
        viaje(recinto, cdl, 30)
        quieto(cdl, 10)
        return p
    }

    @Test
    fun `un dia tipico tiene 3 paradas y 2 trayectos alternados`() {
        val s = Cronologia.segmentar(dia()).segmentos
        assertEquals(listOf("P", "T", "P", "T", "P"), s.map { if (it is Parada) "P" else "T" })
        val p1 = s[0] as Parada
        val t1 = s[1] as Trayecto
        val p2 = s[2] as Parada
        assertTrue(abs((p1.fin - p1.inicio) / 60_000.0 - 20) < 1.5)
        assertTrue("distancia ${t1.distanciaKm}", abs(t1.distanciaKm - 10.2) < 1)
        assertTrue(t1.enVehiculo)
        assertTrue(abs(p2.lat - recinto.first) < 0.001)
        val r = Cronologia.resumir(s)
        assertEquals(3, r.paradas)
        assertTrue(r.toString(), r.enMovimientoMin in 58..62)
    }

    @Test
    fun `detenerse menos de 4 minutos no es parada`() {
        val p = mutableListOf<PuntoCrono>()
        var t = t0
        repeat(30) { k -> p.add(PuntoCrono(-17.39 + k * 0.0004, -66.16, t, 40.0)); t += 4_000 }
        repeat(20) { p.add(PuntoCrono(-17.39 + 30 * 0.0004, -66.16, t, 0.0)); t += 4_000 }
        repeat(30) { k -> p.add(PuntoCrono(-17.39 + (31 + k) * 0.0004, -66.16, t, 40.0)); t += 4_000 }
        val s = Cronologia.segmentar(p).segmentos
        assertEquals(1, s.size)
        assertTrue(s[0] is Trayecto)
    }

    @Test
    fun `descarta puntos imprecisos y saltos imposibles`() {
        val p = listOf(
            PuntoCrono(-17.39, -66.16, t0, precisionM = 5.0),
            PuntoCrono(-17.39, -66.16, t0 + 4000, precisionM = 500.0),
            PuntoCrono(-16.0, -65.0, t0 + 8000, precisionM = 5.0),
            PuntoCrono(-17.3901, -66.16, t0 + 12000, precisionM = 5.0),
        )
        assertEquals(2, Cronologia.depurar(p).size)
    }

    @Test
    fun `douglas peucker conserva extremos esquinas y tiempo`() {
        val recta = (0 until 100).map { k -> PuntoCrono(-17.39 + k * 0.0001, -66.16, t0 + k * 1000L) }
        val esquina = (0 until 100).map { k -> PuntoCrono(-17.39 + 99 * 0.0001, -66.16 + k * 0.0001, t0 + (100 + k) * 1000L) }
        val s = Cronologia.simplificar(recta + esquina, 5.0)
        assertTrue("quedaron ${s.size}", s.size <= 4)
        assertEquals(t0, s.first().ts)
        assertEquals(t0 + 199_000, s.last().ts)
    }

    @Test
    fun `sin puntos o con uno solo no falla`() {
        assertTrue(Cronologia.segmentar(emptyList()).segmentos.isEmpty())
        assertTrue(Cronologia.segmentar(listOf(PuntoCrono(-17.39, -66.16, t0))).segmentos.isEmpty())
    }

    @Test
    fun `posicion interpolada en el tiempo`() {
        val r = listOf(PuntoCrono(0.0, 0.0, 0), PuntoCrono(1.0, 2.0, 1000))
        val p = Cronologia.posicionEn(r, 500)!!
        assertEquals(0.5, p.lat, 1e-9)
        assertEquals(1.0, p.lon, 1e-9)
        assertEquals(0, p.hasta)
        assertEquals(1, Cronologia.posicionEn(r, 5000)!!.hasta)
    }
}
