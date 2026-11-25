package smre.chofer.ui.track

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Route
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import org.osmdroid.config.Configuration
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.BoundingBox
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import org.osmdroid.views.overlay.Polyline
import smre.chofer.data.Punto
import smre.chofer.data.RutaRecinto

/**
 * Mapa real (OpenStreetMap vía osmdroid): muestra la ruta al recinto, la traza
 * GPS del dispositivo, marcadores de origen/destino y controles de zoom.
 * El usuario puede arrastrar, hacer pinza, tocar marcadores y ajustar el encuadre.
 */
@Composable
fun MapaRuta(
    puntos: List<Punto>,
    ruta: RutaRecinto?,
    modifier: Modifier = Modifier,
) {
    val mapaRef = remember { mutableStateOf<MapView?>(null) }
    val claveRuta = remember { mutableStateOf<String?>(null) }

    Box(modifier.clip(RoundedCornerShape(16.dp))) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx: Context ->
                Configuration.getInstance().userAgentValue = ctx.packageName
                MapaSinScroll(ctx).apply {
                    setTileSource(TileSourceFactory.MAPNIK)
                    setMultiTouchControls(true)
                    isTilesScaledToDpi = true
                    controller.setZoom(13.0)
                    controller.setCenter(GeoPoint(-17.39, -66.23))
                    mapaRef.value = this
                }
            },
            update = { mapa ->
                mapa.overlays.clear()

                val traza = puntos
                    .filter { it.lat.isFinite() && it.lon.isFinite() }
                    .map { GeoPoint(it.lat, it.lon) }
                if (traza.size > 1) {
                    // Traza GPS: borde blanco + azul, para que se lea sobre el mapa.
                    mapa.overlays.add(
                        Polyline(mapa).apply {
                            setPoints(traza)
                            outlinePaint.color = android.graphics.Color.WHITE
                            outlinePaint.strokeWidth = 11f
                            outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                            outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                        },
                    )
                    mapa.overlays.add(
                        Polyline(mapa).apply {
                            setPoints(traza)
                            outlinePaint.color = android.graphics.Color.parseColor("#2F80ED")
                            outlinePaint.strokeWidth = 6f
                            outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                            outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                        },
                    )
                }

                val via = ruta?.via
                    ?.filter { it.first.isFinite() && it.second.isFinite() }
                    ?.map { GeoPoint(it.first, it.second) }
                    .orEmpty()
                dibujarRuta(mapa, via, animar = false)

                ruta?.let { r ->
                    marcador(
                        mapa,
                        r.origenLat,
                        r.origenLon,
                        "Salida",
                        "Punto donde se marcó la ruta",
                        icono = pinOrigen(mapa.context),
                        anclaInferior = false,
                    )
                    marcador(
                        mapa,
                        r.destinoLat,
                        r.destinoLon,
                        r.destinoNombre,
                        listOfNotNull(r.destinoCodigo, r.municipio, r.provincia)
                            .joinToString(" · "),
                        icono = pinParada(mapa.context, null, Glifo.ESTRELLA),
                    )
                }

                mapa.invalidate()

                val clave = buildList {
                    ruta?.let { add("${it.origenLat},${it.origenLon},${it.destinoLat},${it.destinoLon}") }
                    if (traza.isNotEmpty()) {
                        add("${traza.size}:${traza.first().latitude}:${traza.last().latitude}")
                    }
                }.joinToString("|")

                if (clave.isNotBlank() && clave != claveRuta.value) {
                    claveRuta.value = clave
                    val paraEncuadrar = via + traza
                    // La vista todavía no tiene medidas durante 'update':
                    // encuadrar aquí bloquea el hilo principal en Projection.
                    mapa.post {
                        if (mapa.width > 0 && mapa.height > 0) {
                            encuadrar(mapa, paraEncuadrar)
                        }
                    }
                }
            },
        )

        Column(
            Modifier
                .align(Alignment.TopEnd)
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            BotonMapa(Icons.Filled.Add, "Acercar mapa") { mapaRef.value?.controller?.zoomIn() }
            BotonMapa(Icons.Filled.Remove, "Alejar mapa") { mapaRef.value?.controller?.zoomOut() }
            BotonMapa(Icons.Filled.Route, "Ajustar a la ruta") {
                mapaRef.value?.let { mapa ->
                    val traza = puntos.map { GeoPoint(it.lat, it.lon) }
                    val via = ruta?.via?.map { GeoPoint(it.first, it.second) }.orEmpty()
                    encuadrar(mapa, via + traza)
                }
            }
            ruta?.let { r ->
                BotonMapa(Icons.Filled.LocationOn, "Centrar en el recinto") {
                    mapaRef.value?.controller?.setCenter(GeoPoint(r.destinoLat, r.destinoLon))
                }
            }
        }
    }
}

@Composable
private fun BotonMapa(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    contenido: String,
    onClick: () -> Unit,
) {
    IconButton(
        onClick = onClick,
        modifier = Modifier
            .size(42.dp)
            .shadow(8.dp, CircleShape, clip = false)
            .clip(CircleShape)
            .background(Color.White),
    ) {
        Icon(icono, contenido, tint = Color(0xFF0A1A33))
    }
}

private fun encuadrar(mapa: MapView, puntos: List<GeoPoint>) {
    val validos = puntos.filter {
        it.latitude.isFinite() && it.longitude.isFinite() &&
            it.latitude in -85.0..85.0 && it.longitude in -180.0..180.0
    }
    if (validos.isEmpty()) return
    val lats = validos.map { it.latitude }
    val lons = validos.map { it.longitude }
    val pad = 0.012
    val caja = BoundingBox(
        lats.max() + pad,
        lons.max() + pad,
        lats.min() - pad,
        lons.min() - pad,
    )
    mapa.zoomToBoundingBox(caja, true, 70)
}

/** MapView que evita que el contenedor Compose se desplace al arrastrar. */
internal class MapaSinScroll(context: Context) : MapView(context) {
    override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean {
        when (event.actionMasked) {
            android.view.MotionEvent.ACTION_DOWN ->
                parent?.requestDisallowInterceptTouchEvent(true)
            android.view.MotionEvent.ACTION_UP,
            android.view.MotionEvent.ACTION_CANCEL,
            -> parent?.requestDisallowInterceptTouchEvent(false)
        }
        return super.dispatchTouchEvent(event)
    }
}

private fun marcador(
    mapa: MapView,
    lat: Double,
    lon: Double,
    titulo: String,
    detalle: String,
    icono: android.graphics.drawable.Drawable? = null,
    anclaInferior: Boolean = true,
) {
    Marker(mapa).apply {
        position = GeoPoint(lat, lon)
        setAnchor(
            Marker.ANCHOR_CENTER,
            if (anclaInferior) 0.93f else Marker.ANCHOR_CENTER,
        )
        title = titulo
        snippet = detalle
        if (icono != null) this.icon = icono
        mapa.overlays.add(this)
    }
}
