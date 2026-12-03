package smre.chofer.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Battery5Bar
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.DirectionsBus
import androidx.compose.material.icons.filled.FactCheck
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.Route
import androidx.compose.material.icons.filled.Sos
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import smre.chofer.data.Stats
import smre.chofer.service.TrackingState
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.Dato
import smre.chofer.ui.components.Encabezado
import smre.chofer.ui.components.Etiqueta
import smre.chofer.ui.components.FilaInfo
import smre.chofer.ui.components.Medidor
import smre.chofer.ui.components.Punto
import smre.chofer.ui.components.SeccionTitulo
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.components.formatearCoordenada
import smre.chofer.ui.components.formatearHora
import smre.chofer.ui.theme.Amber
import smre.chofer.ui.theme.AmberSoft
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
import smre.chofer.ui.theme.NavyLight
import smre.chofer.ui.theme.NavySoft
import smre.chofer.ui.theme.Red
import smre.chofer.ui.theme.RedSoft
import java.util.Locale

@Composable
fun HomeScreen(
    vm: AppViewModel,
    onIrARecorrido: () -> Unit,
    onIrAMaletas: () -> Unit,
    onIrAAlertas: () -> Unit,
    onVerificarRecinto: () -> Unit,
    onMiViaje: () -> Unit,
    onCronologia: () -> Unit = {},
) {
    val reg by vm.registro.collectAsState()
    val estado by vm.tracking.collectAsState()
    val stats by vm.stats.collectAsState()
    val puntos by vm.puntos.collectAsState()
    val sincronizando by vm.sincronizando.collectAsState()
    val bloqueo by vm.bloqueo.collectAsState()

    var segundos by remember { mutableLongStateOf(0L) }
    LaunchedEffect(estado.activo, estado.iniciadoEn) {
        segundos = 0
        while (estado.activo) {
            delay(1000)
            segundos++
        }
    }
    // `activo` y `segundos` forman parte de las claves: si el servicio se
    // detiene, el cronómetro no puede quedarse congelado con el último valor.
    val cronometro = remember(estado.activo, estado.iniciadoEn, segundos) {
        if (!estado.activo) "00:00:00" else {
            val total = ((System.currentTimeMillis() - (estado.iniciadoEn ?: System.currentTimeMillis())) / 1000)
            String.format(Locale.US, "%02d:%02d:%02d", total / 3600, (total % 3600) / 60, total % 60)
        }
    }

    var mostrarSos by remember { mutableStateOf(false) }
    var textoSos by remember { mutableStateOf("") }

    Column(
        Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp),
    ) {
        Encabezado(
            titulo = "Hola, ${reg?.nombre?.split(" ")?.firstOrNull().orEmpty()}",
            subtitulo = "${reg?.cargo.orEmpty()} · ${reg?.municipio.orEmpty()}",
            contenido = {
                Surface(
                    shape = CircleShape,
                    color = Color.White,
                    shadowElevation = 4.dp,
                    border = androidx.compose.foundation.BorderStroke(1.dp, Line),
                    modifier = Modifier.size(46.dp),
                ) {
                    IconButton(onClick = onIrAAlertas) {
                        BadgedBox(
                            badge = {
                                if (stats.alertasSinLeer > 0) {
                                    Badge(containerColor = Red) {
                                        Text(
                                            if (stats.alertasSinLeer > 99) {
                                                "99+"
                                            } else {
                                                "${stats.alertasSinLeer}"
                                            },
                                            color = Color.White,
                                            style = MaterialTheme.typography.labelSmall,
                                        )
                                    }
                                }
                            },
                        ) {
                            Icon(
                                Icons.Filled.Notifications,
                                contentDescription = "Alertas",
                                tint = Navy,
                                modifier = Modifier.size(22.dp),
                            )
                        }
                    }
                }
            },
        )

        bloqueo?.let {
            Aviso(it, tipo = "error")
            Spacer(Modifier.height(12.dp))
        }

        // ------------------------------------------------------ tarjeta GPS
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(24.dp))
                .background(Brush.linearGradient(listOf(Navy, NavySoft)))
                .padding(18.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Punto(if (estado.activo) Green else Muted, 9)
                Spacer(Modifier.width(7.dp))
                Text(
                    if (estado.activo) "RASTREO ACTIVO" else "RASTREO DETENIDO",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (estado.activo) Color(0xFF7BE0A2) else Color(0xFF9FB0C7),
                    letterSpacing = 1.2.sp,
                    fontWeight = FontWeight.Bold,
                )
                Spacer(Modifier.weight(1f))
                if (estado.ahorro) {
                    Etiqueta("Ahorro", GoldSoft, Color(0xFF8A6D0B))
                } else if (estado.activo) {
                    Etiqueta("500 ms", Color(0x33FFFFFF), Color.White)
                }
            }

            Spacer(Modifier.height(14.dp))
            Text(
                cronometro,
                style = MaterialTheme.typography.displaySmall,
                color = Color.White,
                fontSize = 42.sp,
            )
            Text(
                if (estado.activo) "Frecuencia adaptativa de captura" else "Inicie el recorrido al salir al campo",
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFFB9C6DA),
            )

            Spacer(Modifier.height(18.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                MiniDato("${estado.capturados}", "puntos", Color.White)
                MiniDato(String.format(Locale.US, "%.2f", estado.distanciaKm), "km", Color.White)
                MiniDato(estado.pendientes.toString(), "en cola", if (estado.pendientes > 0) Color(0xFFF7D774) else Color.White)
                MiniDato(estado.bateria?.let { "$it%" } ?: "—", "batería", Color.White)
            }

            Spacer(Modifier.height(16.dp))
            BotonPrincipal(
                texto = if (estado.activo) "Detener rastreo" else "Iniciar rastreo GPS",
                onClick = { if (estado.activo) vm.detenerRastreo() else vm.iniciarRastreo() },
                icono = if (estado.activo) Icons.Filled.Pause else Icons.Filled.MyLocation,
                color = if (estado.activo) Color(0xFFB91C1C) else Gold,
                colorTexto = if (estado.activo) Color.White else Navy,
            )
        }

        if (estado.error != null) {
            Spacer(Modifier.height(10.dp))
            Aviso(estado.error!!, tipo = "error")
        }

        Spacer(Modifier.height(16.dp))

        // ----------------------------------------------------------- métricas
        SeccionTitulo("Resumen del dispositivo")
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MetricaCard(
                icono = Icons.Filled.Route,
                valor = stats.total.toString(),
                etiqueta = "Puntos GPS",
                color = Blue,
                fondo = BlueSoft,
                modifier = Modifier.weight(1f),
            )
            MetricaCard(
                icono = Icons.Filled.CloudUpload,
                valor = stats.pendientes.toString(),
                etiqueta = "Por enviar",
                color = if (stats.pendientes > 0) Amber else Green,
                fondo = if (stats.pendientes > 0) AmberSoft else GreenSoft,
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            MetricaCard(
                icono = Icons.Filled.CloudDone,
                valor = stats.enviados.toString(),
                etiqueta = "Sincronizados",
                color = Green,
                fondo = GreenSoft,
                modifier = Modifier.weight(1f),
            )
            MetricaCard(
                icono = Icons.Filled.Sos,
                valor = stats.alertasSinLeer.toString(),
                etiqueta = "Alertas nuevas",
                color = if (stats.alertasSinLeer > 0) Red else Muted,
                fondo = if (stats.alertasSinLeer > 0) RedSoft else Color(0xFFF1F4F9),
                modifier = Modifier.weight(1f),
                onClick = onIrAAlertas,
            )
        }

        Spacer(Modifier.height(16.dp))

        // --------------------------------------------------------- posición
        SeccionTitulo(
            "Última posición",
            accion = {
                Text(
                    "Ver recorrido",
                    style = MaterialTheme.typography.labelMedium,
                    color = Blue,
                    modifier = Modifier.padding(end = 2.dp),
                )
            },
        )
        Tarjeta {
            // Si la app se reinició, el servicio aún no tiene "última": se usa
            // el último punto guardado en SQLite para no mostrar una tarjeta vacía.
            val ultima = estado.ultima ?: puntos.lastOrNull()
            if (ultima == null) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(Color(0xFFF1F4F9)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Filled.LocationOn, null, tint = Muted, modifier = Modifier.size(18.dp))
                    }
                    Spacer(Modifier.width(10.dp))
                    Text(
                        "Todavía no se capturaron puntos GPS en este dispositivo.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                    )
                }
            } else {
                FilaInfo("Latitud", formatearCoordenada(ultima.lat))
                FilaInfo("Longitud", formatearCoordenada(ultima.lon))
                FilaInfo(
                    "Velocidad",
                    String.format(Locale.US, "%.1f km/h", ultima.velocidadKmh),
                )
                FilaInfo(
                    "Precisión",
                    ultima.precisionM?.let { String.format(Locale.US, "± %.0f m", it) } ?: "—",
                )
                FilaInfo("Capturado", formatearHora(ultima.ts))
                Spacer(Modifier.height(8.dp))
                Aviso(
                    if (ultima.enviado) "Punto sincronizado con la API del TED." else "Punto guardado en la cola local.",
                    tipo = if (ultima.enviado) "ok" else "alerta",
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        // ----------------------------------------------------------- acciones
        SeccionTitulo("Acciones rápidas")
        Tarjeta {
            BotonPrincipal(
                texto = if (sincronizando) "Sincronizando…" else "Sincronizar ahora",
                onClick = { vm.sincronizar() },
                cargando = sincronizando,
                icono = Icons.Filled.CloudUpload,
                color = Navy,
            )
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FilaAccion(
                    icono = Icons.Filled.Route,
                    titulo = "Recorrido",
                    detalle = "${stats.pendientes} por enviar",
                    modifier = Modifier.weight(1f),
                    onClick = onIrARecorrido,
                )
                FilaAccion(
                    icono = Icons.Filled.CloudDone,
                    titulo = "Maletas",
                    detalle = "${stats.maletasPendientes} en cola",
                    modifier = Modifier.weight(1f),
                    onClick = onIrAMaletas,
                )
            }
            Spacer(Modifier.height(10.dp))
            FilaAccion(
                icono = Icons.Filled.DirectionsBus,
                titulo = "Mi viaje del día",
                detalle = "Vehículo, ruta y escaneo de sus maletas",
                modifier = Modifier.fillMaxWidth(),
                onClick = onMiViaje,
            )
            Spacer(Modifier.height(10.dp))
            FilaAccion(
                icono = Icons.Filled.History,
                titulo = "Mi cronología",
                detalle = "Paradas y recorrido del día, también sin señal",
                modifier = Modifier.fillMaxWidth(),
                onClick = onCronologia,
            )
            Spacer(Modifier.height(10.dp))
            FilaAccion(
                icono = Icons.Filled.FactCheck,
                titulo = "Verificar mi recinto",
                detalle = "Condiciones y fotos del recinto asignado",
                modifier = Modifier.fillMaxWidth(),
                onClick = onVerificarRecinto,
            )
            Spacer(Modifier.height(10.dp))
            BotonPrincipal(
                texto = "Reportar emergencia (SOS)",
                onClick = { mostrarSos = true },
                icono = Icons.Filled.Sos,
                color = Red,
            )
        }

        Spacer(Modifier.height(22.dp))
    }

    if (mostrarSos) {
        AlertDialog(
            onDismissRequest = { mostrarSos = false },
            title = { Text("Reportar emergencia") },
            text = {
                Column {
                    Text(
                        "Se enviará una alerta con su posición actual al centro de monitoreo del TED.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                    )
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = textoSos,
                        onValueChange = { if (it.length <= 200) textoSos = it },
                        label = { Text("Detalle (opcional)") },
                        modifier = Modifier.fillMaxWidth(),
                        minLines = 2,
                        shape = RoundedCornerShape(12.dp),
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.crearAlertaManual("SOS", textoSos)
                    textoSos = ""
                    mostrarSos = false
                }) {
                    Text("Enviar SOS", color = Red, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { mostrarSos = false }) { Text("Cancelar") }
            },
        )
    }
}

@Composable
private fun MiniDato(valor: String, etiqueta: String, color: Color) {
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
private fun MetricaCard(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    valor: String,
    etiqueta: String,
    color: Color,
    fondo: Color,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
) {
    androidx.compose.material3.Surface(
        onClick = onClick ?: {},
        enabled = onClick != null,
        modifier = modifier,
        shape = RoundedCornerShape(18.dp),
        color = Color.White,
        border = androidx.compose.foundation.BorderStroke(1.dp, Line),
    ) {
        Column(Modifier.padding(14.dp)) {
            Box(
                Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(11.dp))
                    .background(fondo),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icono, null, tint = color, modifier = Modifier.size(18.dp))
            }
            Spacer(Modifier.height(10.dp))
            Text(valor, style = MaterialTheme.typography.headlineSmall, color = Ink)
            Text(etiqueta, style = MaterialTheme.typography.labelSmall, color = Muted)
        }
    }
}

@Composable
private fun FilaAccion(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    titulo: String,
    detalle: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    androidx.compose.material3.Surface(
        onClick = onClick,
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = Color(0xFFF7F9FC),
        border = androidx.compose.foundation.BorderStroke(1.dp, Line),
    ) {
        Row(
            Modifier.padding(horizontal = 12.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(icono, null, tint = Navy, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(8.dp))
            Column {
                Text(titulo, style = MaterialTheme.typography.labelLarge, color = Ink)
                Text(detalle, style = MaterialTheme.typography.labelSmall, color = Muted)
            }
        }
    }
}
