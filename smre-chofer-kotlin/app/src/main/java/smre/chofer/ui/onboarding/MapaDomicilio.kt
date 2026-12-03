package smre.chofer.ui.onboarding

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import org.osmdroid.config.Configuration
import org.osmdroid.events.MapEventsReceiver
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.MapEventsOverlay
import org.osmdroid.views.overlay.Marker
import smre.chofer.ui.track.MapaSinScroll

/**
 * Mapa para marcar el domicilio: un toque coloca el pin y el pin se puede
 * arrastrar. Sin punto previo, muestra el centro de Cochabamba.
 */
@Composable
fun MapaDomicilio(
    lat: Double?,
    lon: Double?,
    onElegir: (Double, Double) -> Unit,
    modifier: Modifier = Modifier,
) {
    val elegir = rememberUpdatedState(onElegir)
    val marcador = remember { arrayOfNulls<Marker>(1) }

    Box(modifier.clip(RoundedCornerShape(16.dp))) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx: Context ->
                Configuration.getInstance().userAgentValue = ctx.packageName
                MapaSinScroll(ctx).apply {
                    setTileSource(TileSourceFactory.MAPNIK)
                    setMultiTouchControls(true)
                    isTilesScaledToDpi = true
                    controller.setZoom(if (lat != null) 16.0 else 9.0)
                    controller.setCenter(GeoPoint(lat ?: -17.39, lon ?: -66.15))
                    overlays.add(
                        MapEventsOverlay(object : MapEventsReceiver {
                            override fun singleTapConfirmedHelper(p: GeoPoint): Boolean {
                                elegir.value(p.latitude, p.longitude)
                                return true
                            }

                            override fun longPressHelper(p: GeoPoint): Boolean = false
                        }),
                    )
                }
            },
            update = { mapa: MapView ->
                if (lat == null || lon == null) return@AndroidView
                val punto = GeoPoint(lat, lon)
                val m = marcador[0] ?: Marker(mapa).also { nuevo ->
                    nuevo.title = "Mi domicilio"
                    nuevo.isDraggable = true
                    nuevo.setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                    nuevo.setOnMarkerDragListener(object : Marker.OnMarkerDragListener {
                        override fun onMarkerDrag(marker: Marker) = Unit
                        override fun onMarkerDragStart(marker: Marker) = Unit
                        override fun onMarkerDragEnd(marker: Marker) {
                            elegir.value(marker.position.latitude, marker.position.longitude)
                        }
                    })
                    mapa.overlays.add(nuevo)
                    marcador[0] = nuevo
                    // Primer punto marcado: acercar para que se vea la calle.
                    if (mapa.zoomLevelDouble < 15.0) mapa.controller.setZoom(16.0)
                }
                if (m.position.latitude != lat || m.position.longitude != lon) {
                    m.position = punto
                    mapa.controller.animateTo(punto)
                }
                mapa.invalidate()
            },
        )
    }
}
