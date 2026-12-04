package smre.chofer.ui.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.Route
import androidx.compose.material.icons.filled.Sos
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.Etiqueta
import smre.chofer.ui.components.FilaMenu
import smre.chofer.ui.components.Punto
import smre.chofer.ui.components.SeccionTitulo
import smre.chofer.ui.components.Separador
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.components.formatearHora
import smre.chofer.ui.theme.Amber
import smre.chofer.ui.theme.AmberSoft
import smre.chofer.ui.theme.Blue
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldSoft
import smre.chofer.ui.theme.Green
import smre.chofer.ui.theme.GreenSoft
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Line
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import smre.chofer.ui.theme.Red
import smre.chofer.ui.theme.RedSoft
import java.util.Locale

/**
 * Inicio del notario. Primero lo que tiene que hacer (rastreo y su jornada),
 * después el estado del envío de datos y al final las consultas. Los datos
 * técnicos (coordenadas, puntos) quedan en las pestañas Recorrido y Perfil.
 */
@Composable
fun HomeScreen(
    vm: AppViewModel,
    onIrARecorrido: () -> Unit,
    onIrAMaletas: () -> Unit,
    onIrAAlertas: () -> Unit,
    onVerificarRecinto: () -> Unit,
    onMiViaje: () -> Unit,
    onSubirMaletas: () -> Unit,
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
            .padding(horizontal = 16.dp),
    ) {
        // ---------------------------------------------------------- saludo
        Row(
            Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    "Hola, ${reg?.nombre?.split(" ")?.firstOrNull().orEmpty()}",
                    style = MaterialTheme.typography.headlineSmall,
                    color = Ink,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    listOfNotNull(reg?.cargo?.ifBlank { null }, reg?.municipio?.ifBlank { null }).joinToString(" en "),
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )
            }
            IconButton(onClick = onIrAAlertas, modifier = Modifier.size(48.dp)) {
                BadgedBox(
                    badge = {
                        if (stats.alertasSinLeer > 0) {
                            Badge(containerColor = Red) {
                                Text(
                                    if (stats.alertasSinLeer > 99) "99+" else "${stats.alertasSinLeer}",
                                    color = Color.White,
                                )
                            }
                        }
                    },
                ) {
                    Icon(
                        Icons.Filled.Notifications,
                        contentDescription = if (stats.alertasSinLeer > 0) {
                            "Alertas, ${stats.alertasSinLeer} sin leer"
                        } else {
                            "Alertas"
                        },
                        tint = Navy,
                        modifier = Modifier.size(24.dp),
                    )
                }
            }
        }

        bloqueo?.let {
            Aviso(it, tipo = "error")
            Spacer(Modifier.height(12.dp))
        }

        // --------------------------------------------------------- rastreo
        TarjetaRastreo(
            activo = estado.activo,
            ahorro = estado.ahorro,
            cronometro = cronometro,
            km = estado.distanciaKm,
            bateria = estado.bateria,
            ultimaHora = (estado.ultima ?: puntos.lastOrNull())?.ts,
            precision = (estado.ultima ?: puntos.lastOrNull())?.precisionM,
            onAlternar = { if (estado.activo) vm.detenerRastreo() else vm.iniciarRastreo() },
        )

        if (estado.error != null) {
            Spacer(Modifier.height(10.dp))
            Aviso(estado.error!!, tipo = "error")
        }

        Spacer(Modifier.height(12.dp))
        EstadoEnvio(
            pendientes = stats.pendientes + stats.maletasPendientes,
            sincronizando = sincronizando,
            onSincronizar = { vm.sincronizar() },
        )

        // ---------------------------------------------------- tu jornada
        Spacer(Modifier.height(18.dp))
        SeccionTitulo("Tu jornada")
        Tarjeta(contenido = {
            FilaMenu(
                paso = 1,
                titulo = "Verificar mi recinto",
                detalle = "Condiciones y fotos del recinto asignado",
                onClick = onVerificarRecinto,
            )
            Separador()
            FilaMenu(
                paso = 2,
                titulo = "Subir maletas al bus",
                detalle = "Escanee cada maleta al subirla a su vehículo",
                onClick = onSubirMaletas,
                destacado = true,
            )
            Separador()
            FilaMenu(
                paso = 3,
                titulo = "Mi viaje del día",
                detalle = "Vehículo, ruta e inicio del recorrido",
                onClick = onMiViaje,
            )
            Separador()
            FilaMenu(
                paso = 4,
                titulo = "Mis maletas",
                detalle = if (stats.maletasPendientes > 0) {
                    "${stats.maletasPendientes} movimientos por enviar"
                } else {
                    "Escanee cada maleta al bajarla en su recinto"
                },
                onClick = onIrAMaletas,
            )
        })

        // ----------------------------------------------------- consultas
        Spacer(Modifier.height(18.dp))
        SeccionTitulo("Consultar")
        Tarjeta(contenido = {
            FilaMenu(
                icono = Icons.Filled.History,
                titulo = "Mi cronología",
                detalle = "Paradas y recorrido del día, también sin señal",
                onClick = onCronologia,
            )
            Separador()
            FilaMenu(
                icono = Icons.Filled.Route,
                titulo = "Mi recorrido GPS",
                detalle = "${stats.total} puntos registrados en este celular",
                onClick = onIrARecorrido,
            )
            Separador()
            FilaMenu(
                icono = Icons.Filled.Notifications,
                titulo = "Alertas",
                detalle = if (stats.alertasSinLeer > 0) "${stats.alertasSinLeer} sin leer" else "Sin alertas nuevas",
                onClick = onIrAAlertas,
                colorIcono = if (stats.alertasSinLeer > 0) Red else Navy,
                fondoIcono = if (stats.alertasSinLeer > 0) RedSoft else Color(0xFFF1F4F9),
            )
        })

        // ------------------------------------------------------------ SOS
        Spacer(Modifier.height(18.dp))
        Surface(
            onClick = { mostrarSos = true },
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            shape = RoundedCornerShape(12.dp),
            color = RedSoft,
            border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFF5C2C2)),
        ) {
            Row(
                Modifier.padding(horizontal = 16.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.Sos, null, tint = Red, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text("Reportar una emergencia", style = MaterialTheme.typography.labelLarge, color = Red)
            }
        }
        Spacer(Modifier.height(24.dp))
    }

    if (mostrarSos) {
        AlertDialog(
            onDismissRequest = { mostrarSos = false },
            containerColor = Color.White,
            shape = RoundedCornerShape(20.dp),
            icon = { Icon(Icons.Filled.Sos, null, tint = Red) },
            title = { Text("Reportar una emergencia") },
            text = {
                Column {
                    Text(
                        "El centro de monitoreo del TED recibirá una alerta con su posición actual.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Muted,
                    )
                    Spacer(Modifier.height(12.dp))
                    OutlinedTextField(
                        value = textoSos,
                        onValueChange = { if (it.length <= 200) textoSos = it },
                        label = { Text("Qué pasó (opcional)") },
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
                    Text("Enviar alerta", color = Red, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { mostrarSos = false }) { Text("Cancelar", color = Muted) }
            },
        )
    }
}

@Composable
private fun TarjetaRastreo(
    activo: Boolean,
    ahorro: Boolean,
    cronometro: String,
    km: Double,
    bateria: Int?,
    ultimaHora: Long?,
    precision: Double?,
    onAlternar: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(Navy)
            .padding(18.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        ) {
            Punto(if (activo) Color(0xFF4ADE80) else Color(0xFF7F8FAB), 9)
            Spacer(Modifier.width(8.dp))
            Text(
                if (activo) "Rastreo activo" else "Rastreo detenido",
                style = MaterialTheme.typography.titleMedium,
                color = Color.White,
            )
            Spacer(Modifier.weight(1f))
            if (ahorro) Etiqueta("Ahorro de batería", GoldSoft, Color(0xFF7A5F08))
        }

        Spacer(Modifier.height(10.dp))
        Text(
            cronometro,
            style = MaterialTheme.typography.displaySmall,
            color = Color.White,
            fontSize = 40.sp,
            fontWeight = FontWeight.SemiBold,
        )
        Text(
            when {
                activo && ultimaHora != null -> "Última posición a las ${formatearHora(ultimaHora)}" +
                    (precision?.let { String.format(Locale.US, ", precisión ± %.0f m", it) } ?: "")
                activo -> "Buscando señal GPS…"
                else -> "Inícielo cuando salga hacia el CDL."
            },
            style = MaterialTheme.typography.bodyMedium,
            color = Color(0xFFB9C6DC),
        )

        Spacer(Modifier.height(14.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            MiniDato(String.format(Locale.US, "%.1f km", km), "recorridos")
            MiniDato(bateria?.let { "$it %" } ?: "—", "batería")
        }

        Spacer(Modifier.height(16.dp))
        BotonPrincipal(
            texto = if (activo) "Detener rastreo" else "Iniciar rastreo",
            onClick = onAlternar,
            icono = if (activo) Icons.Filled.Pause else Icons.Filled.MyLocation,
            color = if (activo) Color.White else Gold,
            colorTexto = if (activo) Red else Navy,
        )
    }
}

@Composable
private fun MiniDato(valor: String, etiqueta: String) {
    Column {
        Text(valor, style = MaterialTheme.typography.titleLarge, color = Color.White, fontWeight = FontWeight.SemiBold)
        Text(etiqueta, style = MaterialTheme.typography.labelMedium, color = Color(0xFF9FB0C7))
    }
}

/** Una sola línea que dice si todo llegó al TED, con la acción para enviarlo ya. */
@Composable
private fun EstadoEnvio(pendientes: Int, sincronizando: Boolean, onSincronizar: () -> Unit) {
    val alDia = pendientes == 0
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = Color.White,
        border = androidx.compose.foundation.BorderStroke(1.dp, Line),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.padding(start = 14.dp, end = 6.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(36.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (alDia) GreenSoft else AmberSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (alDia) Icons.Filled.CloudDone else Icons.Filled.CloudUpload,
                    null,
                    tint = if (alDia) Green else Amber,
                    modifier = Modifier.size(19.dp),
                )
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    if (alDia) "Todo enviado al TED" else "$pendientes datos por enviar",
                    style = MaterialTheme.typography.titleMedium,
                    color = Ink,
                )
                Text(
                    if (alDia) "Se envía solo cuando hay señal" else "Se enviarán al recuperar la señal",
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                )
            }
            if (sincronizando) {
                CircularProgressIndicator(Modifier.padding(12.dp).size(20.dp), color = Blue, strokeWidth = 2.dp)
            } else if (!alDia) {
                TextButton(onClick = onSincronizar) {
                    Text("Enviar ahora", color = Blue, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}
