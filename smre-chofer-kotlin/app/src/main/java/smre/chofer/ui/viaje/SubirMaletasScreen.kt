package smre.chofer.ui.viaje

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DirectionsBus
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.maletas.EscanerQr
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy

/**
 * Escaneo general al subir las maletas al bus. El notario ya está asignado a
 * un vehículo: cada maleta que escanea queda en ese vehículo (en camino),
 * todavía sin dueño. Cada notario se hace cargo de las suyas al bajarlas en su
 * recinto.
 */
@Composable
fun SubirMaletasScreen(vm: AppViewModel, onCerrar: () -> Unit) {
    val ui by vm.viajeUi.collectAsState()
    val contexto = LocalContext.current
    var escaner by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { vm.cargarMiViaje() }
    BackHandler(onBack = { if (escaner) escaner = false else onCerrar() })

    val permisoCamara = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) escaner = true
    }
    val abrirEscaner = {
        val concedido = ContextCompat.checkSelfPermission(contexto, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        if (concedido) escaner = true else permisoCamara.launch(Manifest.permission.CAMERA)
    }

    if (escaner) {
        EscanerQr(
            onCodigo = { valor ->
                escaner = false
                vm.escanearMiMaleta(valor)
            },
            onCerrar = { escaner = false },
        )
        return
    }

    val v = ui.datos
    val total = v?.maletas?.size ?: 0
    val abordo = v?.maletas?.count { it.codigo != null } ?: 0
    val completo = total > 0 && abordo >= total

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
                .padding(horizontal = 6.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onCerrar) { Icon(Icons.Filled.ArrowBack, "Volver", tint = Color.White) }
            Text("Subir maletas al bus", style = MaterialTheme.typography.titleLarge, color = Color.White, fontWeight = FontWeight.Bold)
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (ui.cargando && v == null) Text("Cargando su vehículo…", color = Muted)
            if (v == null) {
                ui.error?.let { Aviso(it, tipo = "error") }
                return@Column
            }

            // ------------------------------------------------ vehículo y conteo
            Tarjeta {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).background(Gold.copy(alpha = 0.25f)),
                        contentAlignment = Alignment.Center,
                    ) { Icon(Icons.Filled.DirectionsBus, null, tint = Navy, modifier = Modifier.size(28.dp)) }
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            v.placa?.let { "Vehículo $it" } ?: "Sin vehículo asignado",
                            style = MaterialTheme.typography.titleMedium,
                            color = Ink,
                        )
                        Text(
                            listOfNotNull(v.vehiculo, v.color, v.cdl?.let { "sale de $it" }).joinToString(" · ")
                                .ifBlank { "La UGLE aún no le asignó vehículo" },
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )
                    }
                }
                if (v.placa != null) {
                    Spacer(Modifier.height(16.dp))
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text("$abordo", style = MaterialTheme.typography.displaySmall, color = Navy, fontWeight = FontWeight.Bold)
                        Text(
                            " de $total maletas a bordo",
                            style = MaterialTheme.typography.titleMedium,
                            color = Muted,
                            modifier = Modifier.padding(bottom = 6.dp),
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    LinearProgressIndicator(
                        progress = { if (total == 0) 0f else abordo / total.toFloat() },
                        modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)),
                        color = if (completo) Color(0xFF15803D) else Navy,
                    )
                }
            }

            // ------------------------------------------------ resultado del último escaneo
            ui.error?.let { Aviso(it, tipo = "error") }
            ui.aviso?.let { Aviso(it, tipo = "ok") }

            if (v.placa != null && !completo) {
                BotonPrincipal(
                    texto = if (ui.trabajando) "Procesando…" else if (abordo == 0) "Escanear maleta" else "Escanear siguiente maleta",
                    icono = Icons.Filled.QrCodeScanner,
                    cargando = ui.trabajando,
                    habilitado = !ui.trabajando,
                    color = Gold,
                    colorTexto = Navy,
                    onClick = abrirEscaner,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Escanee cada maleta al subirla al vehículo. Queda registrada en este bus; " +
                        "cada notario se hace cargo de las suyas al bajarlas en su recinto.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                )
            } else if (completo) {
                Aviso(
                    if (v.iniciado) "Todas las maletas están a bordo y el recorrido está iniciado."
                    else "Todas las maletas están a bordo. Ya puede iniciar el recorrido desde «Mi viaje».",
                    tipo = "ok",
                )
            }

            // ------------------------------------------------ maletas a bordo
            if (abordo > 0) {
                Tarjeta {
                    Text("Maletas a bordo", style = MaterialTheme.typography.titleMedium, color = Ink)
                    Spacer(Modifier.height(6.dp))
                    v.maletas.filter { it.codigo != null }.forEach { m ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.CheckCircle, null, tint = Color(0xFF15803D), modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(10.dp))
                            Text(m.codigo!!, style = MaterialTheme.typography.bodyMedium, color = Ink, modifier = Modifier.weight(1f))
                            Text(
                                when (m.estado) {
                                    "en_camino" -> "En el bus"
                                    "en_recinto", "en_retorno", "en_cdl" -> "Entregada"
                                    else -> m.estado.orEmpty()
                                },
                                style = MaterialTheme.typography.labelMedium,
                                color = Muted,
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}
