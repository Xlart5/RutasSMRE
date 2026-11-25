package smre.chofer.ui.perfil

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatterySaver
import androidx.compose.material.icons.filled.CloudSync
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.GpsFixed
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Router
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import smre.chofer.BuildConfig
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.components.CampoTexto
import smre.chofer.ui.components.Encabezado
import smre.chofer.ui.components.Etiqueta
import smre.chofer.ui.components.FilaInfo
import smre.chofer.ui.components.SeccionTitulo
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.components.formatearFechaHora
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
fun PerfilScreen(vm: AppViewModel) {
    val reg by vm.registro.collectAsState()
    val stats by vm.stats.collectAsState()
    val servidor by vm.servidorUrl.collectAsState()
    val sincronizando by vm.sincronizando.collectAsState()

    var servidorEdit by remember(servidor) { mutableStateOf(servidor) }
    var confirmarBorrado by remember { mutableStateOf(false) }

    Column(
        Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp),
    ) {
        Encabezado(
            titulo = "Mi perfil",
            subtitulo = "Registro único del responsable del dispositivo",
        )

        // ------------------------------------------------------- responsable
        SeccionTitulo("Responsable")
        Tarjeta {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(46.dp)
                        .clip(CircleShape)
                        .background(Navy),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        (reg?.nombre?.trim()?.firstOrNull()?.uppercase() ?: "?"),
                        style = MaterialTheme.typography.titleLarge,
                        color = Gold,
                        fontWeight = FontWeight.Bold,
                    )
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        reg?.nombre.orEmpty(),
                        style = MaterialTheme.typography.titleMedium,
                        color = Ink,
                    )
                    Text(
                        reg?.cargo.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = Muted,
                    )
                }
                Etiqueta(
                    if (reg?.servidorOk == true) "Validado" else "Local",
                    if (reg?.servidorOk == true) GreenSoft else GoldSoft,
                    if (reg?.servidorOk == true) Green else Color(0xFF8A6D0B),
                )
            }
            Spacer(Modifier.height(12.dp))
            FilaInfo("Carnet de identidad", reg?.carnet?.ifBlank { "—" } ?: "—")
            FilaInfo("Registrado", formatearFechaHora(reg?.creadoEn ?: 0))
        }

        Spacer(Modifier.height(14.dp))
        SeccionTitulo("Territorio electoral")
        Tarjeta {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Place, null, tint = Navy, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(
                    "${reg?.municipio.orEmpty()} · ${reg?.provincia.orEmpty()}",
                    style = MaterialTheme.typography.titleMedium,
                    color = Ink,
                )
            }
            Spacer(Modifier.height(10.dp))
            FilaInfo("Circunscripción", reg?.let { "Circunscripción ${it.circunscripcion}" } ?: "—")
            FilaInfo("Provincia", reg?.provincia.orEmpty())
            FilaInfo("Municipio", reg?.municipio.orEmpty())
        }

        Spacer(Modifier.height(14.dp))
        SeccionTitulo("Identidad del dispositivo")
        Tarjeta {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.PhoneAndroid, null, tint = Navy, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text(
                    "IMEI · código único",
                    style = MaterialTheme.typography.labelLarge,
                    color = Ink,
                )
            }
            Spacer(Modifier.height(10.dp))
            Text(
                reg?.imei.orEmpty(),
                style = MaterialTheme.typography.headlineSmall,
                color = Navy,
                fontWeight = FontWeight.Bold,
            )
            Spacer(Modifier.height(6.dp))
            FilaInfo("Fuente", reg?.imeiFuente.orEmpty())
            FilaInfo("Huella", (reg?.fingerprint.orEmpty()).take(24) + "…")
            FilaInfo("Identificador de ruta", (reg?.choferId.orEmpty()).take(18) + "…")
            Spacer(Modifier.height(10.dp))
            Aviso(
                "Este IMEI ya está bloqueado en este teléfono. No es posible registrar otro responsable " +
                    "sin la intervención del administrador del sistema.",
                tipo = "info",
            )
        }

        Spacer(Modifier.height(14.dp))
        SeccionTitulo("Servidor del TED")
        Tarjeta {
            CampoTexto(
                valor = servidorEdit,
                onValorCambio = { servidorEdit = it },
                etiqueta = "Dirección de la API",
                placeholder = "http://192.168.50.200:3000",
                ayuda = "Use la IP del equipo donde corre el backend SMRE.",
                maxCaracteres = 120,
            )
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                BotonSecundario(
                    texto = "Guardar",
                    onClick = { vm.guardarServidor(servidorEdit) },
                    icono = Icons.Filled.Router,
                    modifier = Modifier.weight(1f),
                )
                BotonSecundario(
                    texto = "Probar",
                    onClick = { vm.probarConexion() },
                    icono = Icons.Filled.CloudSync,
                    modifier = Modifier.weight(1f),
                )
            }
        }

        Spacer(Modifier.height(14.dp))
        SeccionTitulo("Datos y sincronización")
        Tarjeta {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                ColumnaDato(stats.total.toString(), "puntos")
                ColumnaDato(stats.pendientes.toString(), "pendientes")
                ColumnaDato(stats.enviados.toString(), "enviados")
                ColumnaDato(stats.alertas.toString(), "alertas")
            }
            Spacer(Modifier.height(14.dp))
            BotonPrincipal(
                texto = if (sincronizando) "Sincronizando…" else "Sincronizar con el TED",
                onClick = { vm.sincronizar() },
                cargando = sincronizando,
                icono = Icons.Filled.CloudSync,
            )
            Spacer(Modifier.height(10.dp))
            BotonSecundario(
                texto = "Exportar recorrido en CSV",
                onClick = { vm.exportarCsv() },
                icono = Icons.Filled.Download,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Spacer(Modifier.height(14.dp))
        SeccionTitulo("Precisión y batería")
        Tarjeta(color = Color(0xFFF9FBFE)) {
            ItemTecnico(
                Icons.Filled.GpsFixed,
                BlueSoft,
                Blue,
                "GPS de alta precisión",
                "Fused Location Provider con prioridad máxima. Captura cada 500 ms en movimiento y cada 3 s " +
                    "cuando el vehículo está detenido más de un minuto.",
            )
            ItemTecnico(
                Icons.Filled.BatterySaver,
                GreenSoft,
                Green,
                "Ahorro inteligente",
                "Sin desplazamiento mínimo forzado: no se descartan puntos. El servicio en primer plano " +
                    "mantiene el rastreo activo con la pantalla apagada.",
            )
            ItemTecnico(
                Icons.Filled.CloudSync,
                GoldSoft,
                Color(0xFF8A6D0B),
                "Cola offline",
                "Cada punto se guarda primero en SQLite y se envía por lotes. Si no hay red, se reintenta " +
                    "automáticamente cada 15 minutos con WorkManager.",
            )
        }

        Spacer(Modifier.height(14.dp))
        Tarjeta {
            FilaInfo("Versión de la app", "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
            FilaInfo("Paquete", BuildConfig.APPLICATION_ID)
            Spacer(Modifier.height(6.dp))
            Text(
                "Sistema de Monitoreo de Recursos Electorales · TED Cochabamba",
                style = MaterialTheme.typography.bodySmall,
                color = Muted,
            )
        }

        Spacer(Modifier.height(10.dp))
        BotonSecundario(
            texto = "Borrar registro local (demostración)",
            onClick = { confirmarBorrado = true },
            icono = Icons.Filled.DeleteForever,
            color = Red,
            modifier = Modifier.fillMaxWidth(),
        )

        Spacer(Modifier.height(26.dp))
    }

    if (confirmarBorrado) {
        AlertDialog(
            onDismissRequest = { confirmarBorrado = false },
            title = { Text("Borrar registro local") },
            text = {
                Text(
                    "Se eliminarán el responsable, los puntos GPS, las alertas y la cola de maletas de este " +
                        "teléfono. El registro en el servidor permanece y el IMEI seguirá vinculado: solo " +
                        "podrá recuperarse el acceso desde este mismo dispositivo.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.reiniciarDispositivo()
                    confirmarBorrado = false
                }) {
                    Text("Borrar", color = Red, fontWeight = FontWeight.Bold)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmarBorrado = false }) { Text("Cancelar") }
            },
        )
    }
}

@Composable
private fun ColumnaDato(valor: String, etiqueta: String) {
    Column {
        Text(
            valor,
            style = MaterialTheme.typography.titleLarge,
            color = Navy,
            fontWeight = FontWeight.Bold,
        )
        Text(etiqueta, style = MaterialTheme.typography.labelSmall, color = Muted)
    }
}

@Composable
private fun ItemTecnico(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    fondo: Color,
    color: Color,
    titulo: String,
    detalle: String,
) {
    Row(Modifier.padding(vertical = 7.dp), verticalAlignment = Alignment.Top) {
        Box(
            Modifier
                .size(30.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(fondo),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icono, null, tint = color, modifier = Modifier.size(15.dp))
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(titulo, style = MaterialTheme.typography.labelLarge, color = Ink)
            Text(detalle, style = MaterialTheme.typography.bodySmall, color = Muted)
        }
    }
}
