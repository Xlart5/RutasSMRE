package smre.chofer.ui.track

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.Route
import androidx.compose.material.icons.outlined.Place
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import org.osmdroid.config.Configuration
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.util.BoundingBox
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import smre.chofer.data.Lugar
import smre.chofer.data.RutaZona
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldLight
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import smre.chofer.util.GeoUtils
import kotlin.math.roundToInt

/**
 * Pestaña de ruta: solo el mapa. Muestra los recintos asignados al municipio y
 * provincia del responsable y la ruta óptima por carretera, con el orden
 * sugerido. Estilo: pines con volumen, ruta con borde blanco y brillo.
 */
@Composable
fun MapaZona(
    ruta: RutaZona?,
    modifier: Modifier = Modifier,
    /** Todos los recintos electorales; se dibujan con marcador 3D diferenciado. */
    todosLosRecintos: List<Lugar> = emptyList(),
    /** Vuelve a pedir la ruta al servidor (botón del mapa). */
    onActualizar: (() -> Unit)? = null,
) {
    val mapaRef = remember { mutableStateOf<MapView?>(null) }
    val clave = remember { mutableStateOf<String?>(null) }
    val animador = remember { mutableStateOf<android.animation.ValueAnimator?>(null) }

    DisposableEffect(Unit) {
        onDispose { animador.value?.cancel() }
    }

    Box(modifier.clip(RoundedCornerShape(24.dp))) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx: Context ->
                Configuration.getInstance().userAgentValue = ctx.packageName
                MapaSinScroll(ctx).apply {
                    setTileSource(TileSourceFactory.MAPNIK)
                    setMultiTouchControls(true)
                    isTilesScaledToDpi = true
                    controller.setZoom(if (ruta != null) 13.0 else 12.0)
                    controller.setCenter(
                        ruta?.let { GeoPoint(it.origenLat, it.origenLon) } ?: GeoPoint(-17.39, -66.23),
                    )
                    mapaRef.value = this
                }
            },
            update = { mapa ->
                val via = ruta?.via
                    ?.filter { it.first.isFinite() && it.second.isFinite() }
                    ?.map { GeoPoint(it.first, it.second) }
                    .orEmpty()
                val claveNueva = ruta?.let {
                    "${it.origenLat},${it.origenLon},${it.paradas.size},${it.via.size}"
                }.orEmpty()

                if (claveNueva.isNotBlank() && claveNueva != clave.value) {
                    val primeraVez = clave.value == null
                    clave.value = claveNueva
                    animador.value?.cancel()
                    mapa.overlays.clear()

                    animador.value = dibujarRuta(mapa, via)

                    // Solo los recintos asignados, numerados en orden de visita.
                    ruta?.paradas?.forEachIndexed { indice, lugar ->
                        val la = lugar.latitud ?: return@forEachIndexed
                        val lo = lugar.longitud ?: return@forEachIndexed
                        if (!la.isFinite() || !lo.isFinite()) return@forEachIndexed
                        marcador(
                            mapa = mapa,
                            lat = la,
                            lon = lo,
                            titulo = "${indice + 1}. ${lugar.nombre}" + if (indice == ruta.miParada) " (su recinto)" else "",
                            detalle = listOfNotNull(
                                lugar.codigo,
                                lugar.municipio ?: ruta.municipio,
                                lugar.provincia ?: ruta.provincia,
                            ).joinToString(" · "),
                            icono = pinParada(mapa.context, indice + 1),
                        )
                    }

                    if (ruta != null) {
                        marcador(
                            mapa = mapa,
                            lat = ruta.origenLat,
                            lon = ruta.origenLon,
                            titulo = ruta.origenTitulo,
                            detalle = ruta.origenDetalle,
                            icono = pinOrigen(mapa.context),
                            anclaInferior = false,
                        )
                    }

                    // Capa de fondo con TODOS los recintos electorales en
                    // marcador 3D diferenciado (no confundir con los pines
                    // numerados azules de la ruta asignada).
                    mapa.overlays.removeAll { it is Marker && it.id == RECINTO_3D_ID }
                    val asignados = ruta?.paradas.orEmpty()
                        .mapNotNull { it.codigo.uppercase() }.toSet()
                    val iconoRecinto = pinRecinto3d(mapa.context)
                    todosLosRecintos.forEach { recinto ->
                        val la = recinto.latitud ?: return@forEach
                        val lo = recinto.longitud ?: return@forEach
                        if (!la.isFinite() || !lo.isFinite()) return@forEach
                        if (recinto.codigo.uppercase() in asignados) return@forEach
                        val m = Marker(mapa).apply {
                            id = RECINTO_3D_ID
                            position = GeoPoint(la, lo)
                            title = recinto.nombre
                            snippet = listOfNotNull(
                                recinto.codigo,
                                recinto.municipio,
                                recinto.provincia,
                            ).joinToString(" · ")
                            icon = iconoRecinto
                            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                        }
                        // Añadir al fondo para no tapar la ruta ni los pines.
                        mapa.overlays.add(0, m)
                    }

                    val todos = via + ruta?.paradas
                        ?.filter { it.latitud != null && it.longitud != null }
                        ?.map { GeoPoint(it.latitud!!, it.longitud!!) }
                        .orEmpty()
                    mapa.post {
                        if (mapa.width > 0 && mapa.height > 0 && todos.isNotEmpty()) {
                            val lats = todos.map { it.latitude }
                            val lons = todos.map { it.longitude }
                            val pad = 0.012
                            mapa.zoomToBoundingBox(
                                BoundingBox(
                                    lats.max() + pad,
                                    lons.max() + pad,
                                    lats.min() - pad,
                                    lons.min() - pad,
                                ),
                                !primeraVez,
                                96,
                            )
                        }
                    }
                }
            },
        )

        ruta?.let { r ->
            val distancia = distanciaRuta(r)
            val minutos = (distancia * 1.25 / (28.0 / 3.6) / 60.0)
                .roundToInt()
                .coerceAtLeast(1)

            // Tarjeta superior: zona asignada + tiempo estimado.
            Row(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(14.dp)
                    .shadow(12.dp, RoundedCornerShape(18.dp), clip = false)
                    .clip(RoundedCornerShape(18.dp))
                    .background(Color.White.copy(alpha = 0.97f))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(
                            Brush.linearGradient(listOf(GoldLight, Gold)),
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.Route,
                        contentDescription = null,
                        tint = Navy,
                        modifier = Modifier.size(19.dp),
                    )
                }
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(
                        "Ruta asignada",
                        style = MaterialTheme.typography.labelLarge,
                        color = Navy,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        listOfNotNull(r.municipio, r.provincia)
                            .distinct()
                            .joinToString(" · ")
                            .ifBlank { "${r.paradas.size} recintos" },
                        style = MaterialTheme.typography.labelSmall,
                        color = Muted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.width(150.dp),
                    )
                }
                Spacer(Modifier.width(8.dp))
                Box(
                    Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(Gold.copy(alpha = 0.18f))
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                ) {
                    Text(
                        "~$minutos min",
                        style = MaterialTheme.typography.labelMedium,
                        color = Navy,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }

            // Pastilla inferior: resumen de la ruta.
            Row(
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 18.dp)
                    .shadow(12.dp, RoundedCornerShape(999.dp), clip = false)
                    .clip(RoundedCornerShape(999.dp))
                    .background(Navy.copy(alpha = 0.94f))
                    .padding(horizontal = 18.dp, vertical = 11.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    Icons.Outlined.Place,
                    contentDescription = null,
                    tint = Gold,
                    modifier = Modifier.size(16.dp),
                )
                Text(
                    "${r.paradas.size} recintos",
                    style = MaterialTheme.typography.labelLarge,
                    color = Color.White,
                )
                Box(
                    Modifier
                        .size(3.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.45f)),
                )
                Text(
                    GeoUtils.formatearDistancia(distancia),
                    style = MaterialTheme.typography.labelLarge,
                    color = Color.White,
                )
                if (r.municipio != null) {
                    Box(
                        Modifier
                            .size(3.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.45f)),
                    )
                    Text(
                        r.municipio,
                        style = MaterialTheme.typography.labelLarge,
                        color = GoldLight,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        Column(
            Modifier
                .align(Alignment.TopEnd)
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Boton(Icons.Filled.Add, "Acercar") { mapaRef.value?.controller?.zoomIn() }
            Boton(Icons.Filled.Remove, "Alejar") { mapaRef.value?.controller?.zoomOut() }
            onActualizar?.let { Boton(Icons.Filled.Refresh, "Actualizar ruta", onClick = it) }
            Boton(Icons.Filled.Route, "Ver toda la ruta") {
                val puntos = ruta?.via?.map { GeoPoint(it.first, it.second) }.orEmpty() +
                    ruta?.paradas
                        ?.filter { it.latitud != null && it.longitud != null }
                        ?.map { GeoPoint(it.latitud!!, it.longitud!!) }
                        .orEmpty()
                if (puntos.size > 1) {
                    val lats = puntos.map { it.latitude }
                    val lons = puntos.map { it.longitude }
                    mapaRef.value?.zoomToBoundingBox(
                        BoundingBox(
                            lats.max() + 0.012,
                            lons.max() + 0.012,
                            lats.min() - 0.012,
                            lons.min() - 0.012,
                        ),
                        true,
                        96,
                    )
                }
            }
        }

        Text(
            "© OpenStreetMap",
            style = MaterialTheme.typography.labelSmall,
            fontSize = 9.sp,
            color = Navy.copy(alpha = 0.55f),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 10.dp, bottom = 4.dp),
        )
    }
}

private fun distanciaRuta(ruta: RutaZona): Double {
    val puntos: List<Pair<Double, Double>> = if (ruta.via.size > 1) {
        ruta.via
    } else {
        buildList {
            add(ruta.origenLat to ruta.origenLon)
            ruta.paradas.forEach { lugar ->
                val la = lugar.latitud
                val lo = lugar.longitud
                if (la != null && lo != null) add(la to lo)
            }
        }
    }
    return puntos.zipWithNext().sumOf { (a, b) ->
        GeoUtils.distanciaM(a.first, a.second, b.first, b.second)
    }
}

@Composable
private fun Boton(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    contenido: String,
    onClick: () -> Unit,
) {
    IconButton(
        onClick = onClick,
        modifier = Modifier
            .size(44.dp)
            .shadow(8.dp, CircleShape, clip = false)
            .clip(CircleShape)
            .background(Color.White),
    ) {
        Icon(icono, contenido, tint = Navy, modifier = Modifier.size(21.dp))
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
private const val RECINTO_3D_ID = "smre-recinto-3d"

