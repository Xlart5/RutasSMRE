package smre.chofer.ui.alertas

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import smre.chofer.data.AlertaLocal
import smre.chofer.data.Catalogos
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.components.Encabezado
import smre.chofer.ui.components.Etiqueta
import smre.chofer.ui.components.SeccionTitulo
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.components.formatearCoordenada
import smre.chofer.ui.components.formatearFechaHora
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
import smre.chofer.ui.theme.Red
import smre.chofer.ui.theme.RedSoft

@Composable
fun AlertasScreen(vm: AppViewModel) {
    val alertas by vm.alertas.collectAsState()
    val stats by vm.stats.collectAsState()

    LazyColumn(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(
            start = 18.dp,
            end = 18.dp,
            bottom = 26.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Encabezado(
                titulo = "Alertas",
                subtitulo = "${stats.alertasSinLeer} sin leer de ${stats.alertas} registradas",
            )
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                BotonSecundario(
                    texto = "Marcar leídas",
                    onClick = { vm.marcarTodasLeidas() },
                    icono = Icons.Filled.DoneAll,
                    habilitado = stats.alertasSinLeer > 0,
                    modifier = Modifier.weight(1f),
                )
                BotonSecundario(
                    texto = "SOS",
                    onClick = { vm.crearAlertaManual("SOS", "") },
                    icono = Icons.Filled.NotificationsActive,
                    color = Red,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        item {
            Aviso(
                "El servidor también genera alertas automáticas (parada, velocidad, batería y precisión) " +
                    "que aparecen en el panel de monitoreo del TED.",
                tipo = "azul",
            )
        }

        if (alertas.isEmpty()) {
            item {
                Tarjeta {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier
                                .size(40.dp)
                                .clip(CircleShape)
                                .background(GreenSoft),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Filled.Shield, null, tint = Green, modifier = Modifier.size(20.dp))
                        }
                        Spacer(Modifier.width(12.dp))
                        Column {
                            Text(
                                "Sin alertas registradas",
                                style = MaterialTheme.typography.titleMedium,
                                color = Ink,
                            )
                            Text(
                                "El recorrido se está registrando con normalidad.",
                                style = MaterialTheme.typography.bodySmall,
                                color = Muted,
                            )
                        }
                    }
                }
            }
        } else {
            item { SeccionTitulo("Historial") }
            items(alertas, key = { it.id }) { alerta ->
                FilaAlerta(alerta, onClick = { vm.marcarAlertaLeida(alerta.id) })
            }
        }
    }
}

@Composable
private fun FilaAlerta(alerta: AlertaLocal, onClick: () -> Unit) {
    val (fondo, color) = when (alerta.severidad) {
        "alta" -> RedSoft to Red
        "media" -> AmberSoft to Amber
        "baja" -> BlueSoft to Blue
        else -> GoldSoft to Color(0xFF8A6D0B)
    }
    val icono = when (alerta.tipo) {
        "SOS" -> Icons.Filled.NotificationsActive
        "PARADA_PROLONGADA", "EXCESO_VELOCIDAD" -> Icons.Filled.NotificationsActive
        else -> Icons.Filled.CheckCircle
    }

    Tarjeta(
        borde = if (alerta.leida) Line else color.copy(alpha = 0.4f),
    ) {
        Row(
            Modifier.fillMaxWidth().clickable(onClick = onClick),
            verticalAlignment = Alignment.Top,
        ) {
            Box(
                Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(11.dp))
                    .background(fondo),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icono, null, tint = color, modifier = Modifier.size(17.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        Catalogos.etiquetaAlerta(alerta.tipo),
                        style = MaterialTheme.typography.labelLarge,
                        color = Ink,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                    )
                    if (!alerta.leida) {
                        Etiqueta("Nueva", GoldSoft, Color(0xFF8A6D0B))
                    }
                }
                Spacer(Modifier.height(3.dp))
                Text(
                    alerta.mensaje,
                    style = MaterialTheme.typography.bodyMedium,
                    color = Ink,
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    formatearFechaHora(alerta.ts),
                    style = MaterialTheme.typography.labelSmall,
                    color = Muted,
                )
                if (alerta.lat != null && alerta.lon != null) {
                    Text(
                        "${formatearCoordenada(alerta.lat)}, ${formatearCoordenada(alerta.lon)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = Muted,
                    )
                }
            }
        }
    }
}
