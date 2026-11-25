package smre.chofer.ui.track

import android.content.Intent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Route
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import smre.chofer.data.Punto
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.components.Encabezado
import smre.chofer.ui.components.Etiqueta
import smre.chofer.ui.components.SeccionTitulo
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.components.formatearCoordenada
import smre.chofer.ui.components.formatearFechaHora
import smre.chofer.ui.components.formatearHora
import smre.chofer.ui.theme.Blue
import smre.chofer.ui.theme.BlueSoft
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldSoft
import smre.chofer.ui.theme.Green
import smre.chofer.ui.theme.GreenSoft
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Line
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import smre.chofer.ui.theme.NavySoft
import smre.chofer.ui.theme.Red
import smre.chofer.ui.theme.RedSoft
import smre.chofer.util.GeoUtils
import java.util.Locale

@Composable
fun TrackScreen(vm: AppViewModel) {
    val puntos by vm.puntos.collectAsState()
    val estado by vm.tracking.collectAsState()
    val archivo by vm.archivoExportado.collectAsState()
    val ruta by vm.rutaRecinto.collectAsState()
    val context = LocalContext.current

    LaunchedEffect(Unit) { vm.cargarRutaRecinto() }

    LaunchedEffect(archivo) {
        val file = archivo ?: return@LaunchedEffect
        try {
            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                file,
            )
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "text/csv"
                putExtra(Intent.EXTRA_STREAM, uri)
                putExtra(Intent.EXTRA_SUBJECT, "Recorrido SMRE")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(
                Intent.createChooser(intent, "Enviar recorrido").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        } catch (_: Exception) {
            // Si no hay app de destino, el archivo queda en la caché interna.
        } finally {
            vm.consumirArchivo()
        }
    }

    val ordenados = remember(puntos) { puntos.sortedBy { it.ts } }
    val distancia = remember(ordenados) {
        var total = 0.0
        for (i in 1 until ordenados.size) {
            val a = ordenados[i - 1]
            val b = ordenados[i]
            val d = GeoUtils.distanciaM(a.lat, a.lon, b.lat, b.lon)
            if (d in 2.0..2_000.0) total += d
        }
        total
    }
    val precisionMedia = remember(ordenados) {
        val valores = ordenados.mapNotNull { it.precisionM }
        if (valores.isEmpty()) null else valores.average()
    }

    LazyColumn(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(
            start = 18.dp,
            end = 18.dp,
            bottom = 26.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Encabezado(
                titulo = "Recorrido",
                subtitulo = "Trazabilidad GPS del material electoral",
            )
        }

        item {
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(22.dp))
                    .background(Navy)
                    .padding(14.dp),
            ) {
                MapaRuta(
                    puntos = ordenados,
                    ruta = ruta,
                    modifier = Modifier.fillMaxWidth().height(300.dp),
                )
                Spacer(Modifier.height(12.dp))
                if (ruta != null) {
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(Gold))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            "Ruta al recinto: ${ruta!!.titulo}" +
                                listOfNotNull(ruta!!.municipio, ruta!!.provincia)
                                    .joinToString(" · ")
                                    .let { if (it.isBlank()) "" else " · $it" },
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFFF0D68A),
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                }
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Resumen("${ordenados.size}", "puntos", Color.White)
                    Resumen(String.format(Locale.US, "%.2f", distancia / 1000.0), "km", Color.White)
                    Resumen(
                        precisionMedia?.let { String.format(Locale.US, "±%.0f", it) } ?: "—",
                        "precisión m",
                        Color(0xFF7BE0A2),
                    )
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                BotonSecundario(
                    texto = "Exportar CSV",
                    onClick = { vm.exportarCsv() },
                    icono = Icons.Filled.Download,
                    modifier = Modifier.weight(1f),
                )
                BotonSecundario(
                    texto = "Actualizar",
                    onClick = { vm.refrescarAhora() },
                    icono = Icons.Filled.Route,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        if (ordenados.isEmpty()) {
            item {
                Tarjeta {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Route, null, tint = Muted, modifier = Modifier.size(20.dp))
                        Spacer(Modifier.width(10.dp))
                        Text(
                            "Aún no hay puntos registrados. Inicie el rastreo desde la pantalla de inicio.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Muted,
                        )
                    }
                }
            }
        } else {
            item {
                Aviso(
                    "El mapa se dibuja con la traza real capturada en este teléfono " +
                        "(${ordenados.size} puntos, ${String.format(Locale.US, "%.2f", distancia / 1000.0)} km).",
                    tipo = "azul",
                )
            }
            item { SeccionTitulo("Puntos capturados", modifier = Modifier.padding(top = 4.dp)) }
            items(ordenados.reversed(), key = { it.id }) { punto ->
                FilaPunto(punto)
            }
        }
    }
}

@Composable
private fun Resumen(valor: String, etiqueta: String, color: Color) {
    Column {
        Text(
            valor,
            style = MaterialTheme.typography.titleLarge,
            color = color,
            fontWeight = FontWeight.Bold,
        )
        Text(etiqueta, style = MaterialTheme.typography.labelSmall, color = Color(0xFF9FB0C7))
    }
}

@Composable
private fun MapaRecorrido(puntos: List<Punto>, modifier: Modifier = Modifier) {
    Box(
        modifier
            .clip(RoundedCornerShape(16.dp))
            .background(Color(0xFF11274A)),
    ) {
        Canvas(Modifier.fillMaxWidth().height(210.dp)) {
            // Retícula de referencia
            val paso = size.minDimension / 8f
            var x = 0f
            while (x <= size.width) {
                drawLine(
                    color = Color(0x14FFFFFF),
                    start = Offset(x, 0f),
                    end = Offset(x, size.height),
                    strokeWidth = 1f,
                )
                x += paso
            }
            var y = 0f
            while (y <= size.height) {
                drawLine(
                    color = Color(0x14FFFFFF),
                    start = Offset(0f, y),
                    end = Offset(size.width, y),
                    strokeWidth = 1f,
                )
                y += paso
            }

            if (puntos.isEmpty()) return@Canvas

            val minLat = puntos.minOf { it.lat }
            val maxLat = puntos.maxOf { it.lat }
            val minLon = puntos.minOf { it.lon }
            val maxLon = puntos.maxOf { it.lon }
            val margenLat = ((maxLat - minLat) * 0.15).coerceAtLeast(0.0004)
            val margenLon = ((maxLon - minLon) * 0.15).coerceAtLeast(0.0004)
            val lat0 = minLat - margenLat
            val lat1 = maxLat + margenLat
            val lon0 = minLon - margenLon
            val lon1 = maxLon + margenLon
            val ancho = size.width - 24f
            val alto = size.height - 24f

            fun punto(p: Punto): Offset {
                val px = ((p.lon - lon0) / (lon1 - lon0)).toFloat()
                val py = 1f - ((p.lat - lat0) / (lat1 - lat0)).toFloat()
                return Offset(12f + px * ancho, 12f + py * alto)
            }

            if (puntos.size > 1) {
                val trazo = Path().apply {
                    val inicio = punto(puntos[0])
                    moveTo(inicio.x, inicio.y)
                    for (i in 1 until puntos.size) {
                        val o = punto(puntos[i])
                        lineTo(o.x, o.y)
                    }
                }
                // Sombra suave del recorrido
                drawPath(
                    trazo,
                    color = Color(0x33000000),
                    style = androidx.compose.ui.graphics.drawscope.Stroke(width = 8f, cap = StrokeCap.Round),
                )
                drawPath(trazo, color = Gold, style = androidx.compose.ui.graphics.drawscope.Stroke(
                    width = 4f,
                    cap = StrokeCap.Round,
                ))
            }

            puntos.forEachIndexed { index, p ->
                val o = punto(p)
                val esUltimo = index == puntos.lastIndex
                drawCircle(
                    color = if (esUltimo) Green else Color.White,
                    radius = if (esUltimo) 7f else 3f,
                    center = o,
                )
                if (esUltimo) {
                    drawCircle(color = Color(0x557BE0A2), radius = 14f, center = o)
                }
            }
        }

        if (puntos.isEmpty()) {
            Text(
                "Sin datos de recorrido",
                style = MaterialTheme.typography.bodyMedium,
                color = Color(0xFF8FA3BF),
                modifier = Modifier.align(Alignment.Center),
            )
        } else {
            Row(
                Modifier
                    .align(Alignment.TopStart)
                    .padding(10.dp)
                    .clip(CircleShape)
                    .background(Color(0x99000000))
                    .padding(horizontal = 9.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(7.dp).clip(CircleShape).background(Gold))
                Spacer(Modifier.width(6.dp))
                Text(
                    "Traza GPS",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color.White,
                )
            }
        }
    }
}

@Composable
private fun FilaPunto(p: Punto) {
    Tarjeta(borde = if (p.enviado) Line else Color(0xFFF3D9A8)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(32.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (p.enviado) GreenSoft else GoldSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (p.enviado) Icons.Filled.CloudDone else Icons.Filled.CloudOff,
                    null,
                    tint = if (p.enviado) Green else Color(0xFF8A6D0B),
                    modifier = Modifier.size(16.dp),
                )
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    "${formatearCoordenada(p.lat)}, ${formatearCoordenada(p.lon)}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Ink,
                    fontWeight = FontWeight.Medium,
                )
                Text(
                    "${formatearHora(p.ts)} · ${String.format(Locale.US, "%.0f km/h", p.velocidadKmh)}" +
                        (p.precisionM?.let { " · ±${it.toInt()} m" } ?: ""),
                    style = MaterialTheme.typography.labelSmall,
                    color = Muted,
                )
            }
            if (p.enviado) {
                Etiqueta("Enviado", GreenSoft, Green)
            } else {
                Etiqueta("En cola", GoldSoft, Color(0xFF8A6D0B))
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            formatearFechaHora(p.ts),
            style = MaterialTheme.typography.labelSmall,
            color = Muted,
        )
    }
}

