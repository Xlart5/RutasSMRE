package smre.chofer.ui.cronologia

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.DirectionsBus
import androidx.compose.material.icons.filled.DirectionsWalk
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import smre.chofer.data.Lugar
import smre.chofer.data.cronologia.Cronologia
import smre.chofer.data.cronologia.CronologiaLocal
import smre.chofer.data.cronologia.DiaCronologia
import smre.chofer.data.cronologia.ZONA_BOLIVIA
import smre.chofer.data.cronologia.hoyBolivia
import smre.chofer.di.ServiceLocator
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.theme.Blue
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldSoft
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Line
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

private val VELOCIDADES = listOf(10, 50, 100, 500)
private val FORMATO_HORA = DateTimeFormatter.ofPattern("HH:mm", Locale("es", "BO")).withZone(ZONA_BOLIVIA)
private val FORMATO_FECHA = DateTimeFormatter.ofPattern("EEEE d 'de' MMMM", Locale("es", "BO"))

private fun hora(ms: Long) = FORMATO_HORA.format(Instant.ofEpochMilli(ms))

private fun duracion(ms: Long): String {
    val min = Math.round(ms / 60_000.0)
    return if (min < 60) "$min min" else "${min / 60} h ${min % 60} min"
}

/**
 * Cronología del día en el celular, SIN conexión: usa los puntos GPS y los
 * eventos de maletas guardados localmente. Paradas, trayectos, resumen y
 * reproducción del recorrido sobre el mapa.
 */
@Composable
fun CronologiaScreen(lugaresConocidos: List<Lugar>, onCerrar: () -> Unit) {
    val fuente = remember { CronologiaLocal(ServiceLocator.db) }
    var dias by remember { mutableStateOf<List<LocalDate>>(emptyList()) }
    var fecha by remember { mutableStateOf(hoyBolivia()) }
    var dia by remember { mutableStateOf<DiaCronologia?>(null) }
    var cargando by remember { mutableStateOf(true) }
    var seleccion by remember { mutableStateOf<Int?>(null) }
    var tiempo by remember { mutableStateOf<Long?>(null) }
    var reproduciendo by remember { mutableStateOf(false) }
    var velocidad by remember { mutableIntStateOf(100) }

    BackHandler(onBack = onCerrar)

    LaunchedEffect(Unit) {
        dias = fuente.dias()
        if (dias.isNotEmpty() && fecha !in dias) fecha = dias.first()
    }
    LaunchedEffect(fecha) {
        cargando = true
        reproduciendo = false
        tiempo = null
        seleccion = null
        dia = fuente.dia(fecha, lugaresConocidos)
        cargando = false
    }

    val d = dia
    val inicio = d?.recorrido?.firstOrNull()?.ts
    val fin = d?.recorrido?.lastOrNull()?.ts

    // Reproducción: avanza el reloj del recorrido a "velocidad" veces el real.
    LaunchedEffect(reproduciendo, velocidad, d) {
        if (!reproduciendo || inicio == null || fin == null) return@LaunchedEffect
        if (tiempo == null || tiempo!! >= fin) tiempo = inicio
        var previo = withFrameMillis { it }
        while (reproduciendo) {
            val ahora = withFrameMillis { it }
            val siguiente = (tiempo ?: inicio) + (ahora - previo) * velocidad
            previo = ahora
            if (siguiente >= fin) {
                tiempo = fin
                reproduciendo = false
            } else {
                tiempo = siguiente
            }
        }
    }

    // Segmento en curso durante la reproducción (para marcarlo en la lista).
    val enCurso = if (tiempo != null && d != null) {
        d.segmentos.indexOfFirst { tiempo!! in it.inicio..it.fin }.takeIf { it >= 0 }
    } else null

    Column(
        Modifier
            .fillMaxSize()
            .background(Color(0xFFF4F6FA))
            .statusBarsPadding(),
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .background(Navy)
                .padding(horizontal = 4.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onCerrar) {
                Icon(Icons.Filled.ArrowBack, "Volver", tint = Color.White)
            }
            Column(Modifier.weight(1f)) {
                Text("Mi cronología", style = MaterialTheme.typography.titleMedium, color = Color.White, fontWeight = FontWeight.Bold)
                Text("Funciona sin conexión · últimos 7 días", style = MaterialTheme.typography.bodySmall, color = Color(0xFFB9C6DA))
            }
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SelectorDia(
                fecha = fecha,
                anterior = dias.firstOrNull { it.isBefore(fecha) },
                siguiente = dias.lastOrNull { it.isAfter(fecha) },
                onCambiar = { fecha = it },
            )

            when {
                cargando -> Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = Gold)
                }
                d == null || d.recorrido.isEmpty() -> Aviso(
                    texto = "No hay recorrido guardado en este celular para ese día. " +
                        "La cronología se arma con los puntos GPS que el celular registra durante el recorrido.",
                )
                else -> {
                    Resumen(d)
                    MapaCronologia(
                        dia = d,
                        resaltado = seleccion?.let { d.segmentos.getOrNull(it) },
                        tiempo = tiempo,
                        onSeleccionarParada = { seleccion = if (seleccion == it) null else it },
                        modifier = Modifier.fillMaxWidth().height(320.dp),
                    )
                    Reproduccion(
                        reproduciendo = reproduciendo,
                        velocidad = velocidad,
                        tiempo = tiempo ?: inicio!!,
                        inicio = inicio!!,
                        fin = fin!!,
                        onAlternar = { reproduciendo = !reproduciendo },
                        onVelocidad = { velocidad = it },
                        onBuscar = { tiempo = it },
                        onPausar = { reproduciendo = false },
                    )
                    ListaSegmentos(
                        dia = d,
                        seleccion = seleccion,
                        enCurso = enCurso,
                        onSeleccionar = { i ->
                            seleccion = if (seleccion == i) null else i
                            if (!reproduciendo) tiempo = d.segmentos[i].inicio
                        },
                    )
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@Composable
private fun SelectorDia(fecha: LocalDate, anterior: LocalDate?, siguiente: LocalDate?, onCambiar: (LocalDate) -> Unit) {
    Tarjeta {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { anterior?.let(onCambiar) }, enabled = anterior != null) {
                Icon(Icons.Filled.ChevronLeft, "Día anterior con recorrido", tint = if (anterior != null) Navy else Line)
            }
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    if (fecha == hoyBolivia()) "Hoy" else FORMATO_FECHA.format(fecha).replaceFirstChar { it.uppercase() },
                    style = MaterialTheme.typography.titleSmall,
                    color = Ink,
                    fontWeight = FontWeight.Bold,
                )
                Text(fecha.toString(), style = MaterialTheme.typography.bodySmall, color = Muted)
            }
            IconButton(onClick = { siguiente?.let(onCambiar) }, enabled = siguiente != null) {
                Icon(Icons.Filled.ChevronRight, "Día siguiente con recorrido", tint = if (siguiente != null) Navy else Line)
            }
        }
    }
}

@Composable
private fun Resumen(d: DiaCronologia) {
    val r = d.resumen
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Indicador("Distancia", "${r.distanciaKm} km", Modifier.weight(1f))
        Indicador("En movimiento", duracion(r.enMovimientoMin * 60_000), Modifier.weight(1f))
        Indicador("Detenido", duracion(r.detenidoMin * 60_000), Modifier.weight(1f))
    }
    Text(
        "${r.paradas} paradas · ${hora(d.recorrido.first().ts)} a ${hora(d.recorrido.last().ts)} · ${d.puntosGps} puntos GPS",
        style = MaterialTheme.typography.bodySmall,
        color = Muted,
    )
}

@Composable
private fun Indicador(titulo: String, valor: String, modifier: Modifier) {
    Column(
        modifier
            .clip(RoundedCornerShape(14.dp))
            .background(Color.White)
            .border(1.dp, Line, RoundedCornerShape(14.dp))
            .padding(10.dp),
    ) {
        Text(titulo.uppercase(), style = MaterialTheme.typography.labelSmall, color = Muted)
        Spacer(Modifier.height(2.dp))
        Text(valor, style = MaterialTheme.typography.titleSmall, color = Navy, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun Reproduccion(
    reproduciendo: Boolean,
    velocidad: Int,
    tiempo: Long,
    inicio: Long,
    fin: Long,
    onAlternar: () -> Unit,
    onVelocidad: (Int) -> Unit,
    onBuscar: (Long) -> Unit,
    onPausar: () -> Unit,
) {
    // Solo el usuario pausa al tocar o arrastrar la barra: onValueChange también
    // puede llegar por la actualización del valor durante la reproducción.
    val interaccion = remember { MutableInteractionSource() }
    val arrastrando by interaccion.collectIsDraggedAsState()
    val presionado by interaccion.collectIsPressedAsState()
    LaunchedEffect(arrastrando, presionado) { if (arrastrando || presionado) onPausar() }
    Tarjeta {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(
                onClick = onAlternar,
                modifier = Modifier.size(44.dp).clip(CircleShape).background(Navy),
            ) {
                Icon(
                    if (reproduciendo) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                    if (reproduciendo) "Pausar" else "Reproducir el recorrido",
                    tint = Color.White,
                )
            }
            Spacer(Modifier.width(10.dp))
            Text(hora(tiempo), style = MaterialTheme.typography.titleMedium, color = Ink, fontWeight = FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            VELOCIDADES.forEach { v ->
                val activa = v == velocidad
                Text(
                    "$v×",
                    modifier = Modifier
                        .padding(start = 4.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (activa) GoldSoft else Color.Transparent)
                        .border(1.dp, if (activa) Gold else Line, RoundedCornerShape(10.dp))
                        .clickable { onVelocidad(v) }
                        .padding(horizontal = 8.dp, vertical = 5.dp),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (activa) Navy else Muted,
                    fontWeight = if (activa) FontWeight.Bold else FontWeight.Normal,
                )
            }
        }
        Slider(
            value = (tiempo - inicio).toFloat(),
            onValueChange = { onBuscar(inicio + it.toLong()) },
            valueRange = 0f..(fin - inicio).coerceAtLeast(1).toFloat(),
            interactionSource = interaccion,
            colors = SliderDefaults.colors(thumbColor = Blue, activeTrackColor = Blue, inactiveTrackColor = Line),
        )
        Row {
            Text(hora(inicio), style = MaterialTheme.typography.labelSmall, color = Muted)
            Spacer(Modifier.weight(1f))
            Text(hora(fin), style = MaterialTheme.typography.labelSmall, color = Muted)
        }
    }
}

@Composable
private fun ListaSegmentos(dia: DiaCronologia, seleccion: Int?, enCurso: Int?, onSeleccionar: (Int) -> Unit) {
    var numero = 0
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        dia.segmentos.forEachIndexed { i, s ->
            val elegido = seleccion == i
            val activo = enCurso == i
            val eventos = dia.eventos.filter { it.segmento == i }
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(if (elegido) GoldSoft else Color.White)
                    .border(
                        if (activo || elegido) 2.dp else 1.dp,
                        when {
                            activo -> Blue
                            elegido -> Gold
                            else -> Line
                        },
                        RoundedCornerShape(16.dp),
                    )
                    .clickable { onSeleccionar(i) }
                    .padding(12.dp),
            ) {
                when (s) {
                    is Cronologia.Parada -> {
                        numero++
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                Modifier.size(28.dp).clip(CircleShape).background(Navy).border(2.dp, Gold, CircleShape),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text("$numero", color = Color.White, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                            }
                            Spacer(Modifier.width(10.dp))
                            Column {
                                Text(
                                    dia.lugares[i] ?: "Parada $numero",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = Ink,
                                    fontWeight = FontWeight.Bold,
                                )
                                Text(
                                    "${hora(s.inicio)} – ${hora(s.fin)} · ${duracion(s.fin - s.inicio)}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Muted,
                                )
                            }
                        }
                    }
                    is Cronologia.Trayecto -> Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            if (s.enVehiculo) Icons.Filled.DirectionsBus else Icons.Filled.DirectionsWalk,
                            null,
                            tint = Blue,
                            modifier = Modifier.size(22.dp),
                        )
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text(
                                if (s.enVehiculo) "En vehículo" else "A pie",
                                style = MaterialTheme.typography.titleSmall,
                                color = Ink,
                            )
                            Text(
                                "${hora(s.inicio)} – ${hora(s.fin)} · ${duracion(s.fin - s.inicio)} · ${s.distanciaKm} km · " +
                                    "${s.velocidadPromKmh} km/h prom.",
                                style = MaterialTheme.typography.bodySmall,
                                color = Muted,
                            )
                        }
                    }
                }
                eventos.forEach { e ->
                    Spacer(Modifier.height(6.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 38.dp)) {
                        Box(Modifier.size(7.dp).clip(CircleShape).background(Gold))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            "${hora(e.ts)} · ${e.texto}" + (e.referencia?.let { " · $it" } ?: ""),
                            style = MaterialTheme.typography.bodySmall,
                            color = Ink,
                        )
                    }
                }
            }
        }
    }
}
