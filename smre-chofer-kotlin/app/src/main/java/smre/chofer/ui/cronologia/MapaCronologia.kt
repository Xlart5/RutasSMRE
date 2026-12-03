package smre.chofer.ui.cronologia

import android.content.Context
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import org.osmdroid.config.Configuration
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.BoundingBox
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import org.osmdroid.views.overlay.Polyline
import smre.chofer.data.cronologia.Cronologia
import smre.chofer.data.cronologia.DiaCronologia
import smre.chofer.ui.track.MapaSinScroll
import smre.chofer.ui.track.pinParada

/** Capas que se crean una sola vez: durante la reproducción solo cambian sus puntos. */
private class Capas(
    val base: Polyline,
    val tramo: Polyline,
    val progreso: Polyline,
    val marcador: Marker,
    var paradas: List<Marker> = emptyList(),
)

private fun linea(mapa: MapView, color: String, ancho: Float) = Polyline(mapa).apply {
    outlinePaint.color = android.graphics.Color.parseColor(color)
    outlinePaint.strokeWidth = ancho
    outlinePaint.strokeCap = Paint.Cap.ROUND
    outlinePaint.strokeJoin = Paint.Join.ROUND
    // Sin globo al tocar la línea.
    setOnClickListener { _, _, _ -> false }
}

/**
 * Mapa de la cronología: recorrido del día (gris), paradas numeradas, tramo
 * elegido (dorado) y la reproducción (la línea azul crece y el marcador avanza).
 */
@Composable
fun MapaCronologia(
    dia: DiaCronologia,
    resaltado: Cronologia.Segmento?,
    tiempo: Long?,
    onSeleccionarParada: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    var mapa by remember { mutableStateOf<MapView?>(null) }
    var capas by remember { mutableStateOf<Capas?>(null) }

    AndroidView(
        modifier = modifier.clip(RoundedCornerShape(16.dp)),
        factory = { ctx: Context ->
            Configuration.getInstance().userAgentValue = ctx.packageName
            MapaSinScroll(ctx).apply {
                setTileSource(TileSourceFactory.MAPNIK)
                setMultiTouchControls(true)
                isTilesScaledToDpi = true
                controller.setZoom(12.0)
                controller.setCenter(GeoPoint(-17.39, -66.16))
                val c = Capas(
                    base = linea(this, "#94A3B8", 9f),
                    tramo = linea(this, "#C9A227", 14f),
                    progreso = linea(this, "#1D4ED8", 10f),
                    marcador = Marker(this).apply {
                        icon = GradientDrawable().apply {
                            shape = GradientDrawable.OVAL
                            setColor(android.graphics.Color.parseColor("#1D4ED8"))
                            setStroke(6, android.graphics.Color.WHITE)
                            setSize(44, 44)
                        }
                        setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
                        setInfoWindow(null)
                    },
                )
                overlays.addAll(listOf(c.base, c.tramo, c.progreso))
                capas = c
                mapa = this
            }
        },
    )

    DisposableEffect(Unit) { onDispose { mapa?.onDetach() } }

    // Recorrido y paradas: cambian al elegir otro día.
    LaunchedEffect(dia, capas) {
        val m = mapa ?: return@LaunchedEffect
        val c = capas ?: return@LaunchedEffect
        val puntos = dia.recorrido.map { GeoPoint(it.lat, it.lon) }
        c.base.setPoints(puntos)
        m.overlays.removeAll(c.paradas.toSet())
        var n = 0
        c.paradas = dia.segmentos.mapIndexedNotNull { i, s ->
            if (s !is Cronologia.Parada) return@mapIndexedNotNull null
            n++
            Marker(m).apply {
                position = GeoPoint(s.lat, s.lon)
                icon = pinParada(m.context, n)
                setAnchor(Marker.ANCHOR_CENTER, 0.93f)
                setInfoWindow(null)
                setOnMarkerClickListener { _, _ ->
                    onSeleccionarParada(i)
                    true
                }
            }
        }
        // Las paradas van debajo del marcador de reproducción.
        m.overlays.removeAll(setOf(c.marcador))
        m.overlays.addAll(c.paradas)
        m.invalidate()
        m.post { if (m.width > 0) encuadrar(m, puntos) }
    }

    LaunchedEffect(resaltado, dia, capas) {
        val m = mapa ?: return@LaunchedEffect
        val c = capas ?: return@LaunchedEffect
        if (resaltado == null) {
            c.tramo.setPoints(emptyList())
            m.invalidate()
            return@LaunchedEffect
        }
        val tramo = buildList {
            Cronologia.posicionEn(dia.recorrido, resaltado.inicio)?.let { add(GeoPoint(it.lat, it.lon)) }
            dia.recorrido.filter { it.ts in resaltado.inicio..resaltado.fin }.forEach { add(GeoPoint(it.lat, it.lon)) }
            Cronologia.posicionEn(dia.recorrido, resaltado.fin)?.let { add(GeoPoint(it.lat, it.lon)) }
        }
        c.tramo.setPoints(if (tramo.size > 1) tramo else emptyList())
        m.invalidate()
        if (resaltado is Cronologia.Parada) {
            m.controller.animateTo(GeoPoint(resaltado.lat, resaltado.lon), 16.0, 600L)
        } else if (tramo.size > 1) {
            m.post { if (m.width > 0) encuadrar(m, tramo) }
        }
    }

    LaunchedEffect(tiempo, dia, capas) {
        val m = mapa ?: return@LaunchedEffect
        val c = capas ?: return@LaunchedEffect
        val pos = tiempo?.let { Cronologia.posicionEn(dia.recorrido, it) }
        if (pos == null) {
            c.progreso.setPoints(emptyList())
            m.overlays.remove(c.marcador)
            m.invalidate()
            return@LaunchedEffect
        }
        val aqui = GeoPoint(pos.lat, pos.lon)
        c.progreso.setPoints(dia.recorrido.take(pos.hasta + 1).map { GeoPoint(it.lat, it.lon) } + aqui)
        c.marcador.position = aqui
        if (!m.overlays.contains(c.marcador)) m.overlays.add(c.marcador)
        // Si el marcador se sale de la vista, el mapa lo sigue.
        val caja = m.boundingBox
        if (m.width > 0 && !caja.increaseByScale(0.8f).contains(aqui)) m.controller.setCenter(aqui)
        m.invalidate()
    }
}

private fun encuadrar(mapa: MapView, puntos: List<GeoPoint>) {
    if (puntos.isEmpty()) return
    if (puntos.size == 1) {
        mapa.controller.setZoom(16.0)
        mapa.controller.setCenter(puntos[0])
        return
    }
    val pad = 0.003
    val caja = BoundingBox(
        puntos.maxOf { it.latitude } + pad,
        puntos.maxOf { it.longitude } + pad,
        puntos.minOf { it.latitude } - pad,
        puntos.minOf { it.longitude } - pad,
    )
    mapa.zoomToBoundingBox(caja, false, 110)
}
