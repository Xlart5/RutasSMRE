package smre.chofer.ui.maletas

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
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
import smre.chofer.data.MaletaViaje
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.Encabezado
import smre.chofer.ui.components.Etiqueta
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.theme.Amber
import smre.chofer.ui.theme.AmberSoft
import smre.chofer.ui.theme.Blue
import smre.chofer.ui.theme.BlueSoft
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldSoft
import smre.chofer.ui.theme.Green
import smre.chofer.ui.theme.GreenSoft
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy

/** Color de fondo, color de texto y etiqueta de cada estado. */
private fun estilo(estado: String?): Triple<Color, Color, String> = when (estado) {
    null -> Triple(Color(0xFFF1F5F9), Muted, "Por recibir")
    "en_recinto" -> Triple(GreenSoft, Green, "En su recinto")
    "en_retorno" -> Triple(AmberSoft, Amber, "De regreso")
    "en_cdl" -> Triple(BlueSoft, Blue, "Devuelta al CDL")
    else -> Triple(Color(0xFFF1F5F9), Muted, estado)
}

/**
 * Mis maletas: la lista de las maletas del notario con su estado por color.
 * Al escanear una, pasa directo a su siguiente estado (llegada al recinto,
 * salida de regreso, llegada al CDL), igual que al subirlas al bus.
 */
@Composable
fun MisMaletasScreen(vm: AppViewModel) {
    val ui by vm.viajeUi.collectAsState()
    val contexto = LocalContext.current
    var escaner by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { vm.cargarMiViaje() }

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
                vm.escanearEntrega(valor)
            },
            onCerrar = { escaner = false },
        )
        return
    }

    val v = ui.datos
    val mias = v?.misMaletas.orEmpty()
    val recibidas = mias.count { it.codigo != null }

    LazyColumn(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(start = 18.dp, end = 18.dp, bottom = 26.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Encabezado(titulo = "Mis maletas", subtitulo = "Escanee cada maleta al bajarla en su recinto") {
                IconButton(onClick = { vm.cargarMiViaje() }) {
                    Icon(Icons.Filled.Refresh, "Actualizar", tint = Navy)
                }
            }
        }

        if (v == null) {
            item {
                if (ui.cargando) Text("Cargando sus maletas…", color = Muted)
                ui.error?.let { Aviso(it, tipo = "error") }
            }
            return@LazyColumn
        }

        // ------------------------------------------------------ recinto y conteo
        item {
            Tarjeta {
                Text(v.recinto ?: "Sin recinto asignado", style = MaterialTheme.typography.titleMedium, color = Ink)
                if (mias.isNotEmpty()) {
                    Spacer(Modifier.height(12.dp))
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text("$recibidas", style = MaterialTheme.typography.displaySmall, color = Navy, fontWeight = FontWeight.Bold)
                        Text(
                            " de ${mias.size} maletas recibidas",
                            style = MaterialTheme.typography.titleMedium,
                            color = Muted,
                            modifier = Modifier.padding(bottom = 6.dp),
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    LinearProgressIndicator(
                        progress = { recibidas / mias.size.toFloat() },
                        modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)),
                        color = if (recibidas >= mias.size) Green else Navy,
                    )
                } else {
                    Spacer(Modifier.height(6.dp))
                    Text("No tiene maletas asignadas.", style = MaterialTheme.typography.bodySmall, color = Muted)
                }
            }
        }

        // ------------------------------------------------------ último escaneo
        ui.error?.let { item { Aviso(it, tipo = "error") } }
        ui.aviso?.let { item { Aviso(it, tipo = "ok") } }

        if (mias.isNotEmpty()) {
            item {
                BotonPrincipal(
                    texto = if (ui.trabajando) "Procesando…" else if (ui.ultimaEscaneada == null) "Escanear maleta" else "Escanear siguiente maleta",
                    icono = Icons.Filled.QrCodeScanner,
                    cargando = ui.trabajando,
                    habilitado = !ui.trabajando,
                    color = Gold,
                    colorTexto = Navy,
                    onClick = abrirEscaner,
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            // -------------------------------------------------- lista por colores
            item {
                Tarjeta {
                    Text("Sus maletas", style = MaterialTheme.typography.titleMedium, color = Ink)
                    Spacer(Modifier.height(6.dp))
                    mias.forEach { FilaMaleta(it, resaltada = it.codigo != null && it.codigo == ui.ultimaEscaneada) }
                }
            }
        }
    }
}

@Composable
private fun FilaMaleta(m: MaletaViaje, resaltada: Boolean) {
    val (fondo, color, etiqueta) = estilo(m.estado)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 3.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(if (resaltada) GoldSoft else Color.Transparent)
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(12.dp).clip(CircleShape).background(if (m.estado == null) Color(0xFFCBD5E1) else color))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text("Maleta ${m.mesa}", style = MaterialTheme.typography.bodyMedium, color = Ink, fontWeight = FontWeight.Bold)
            Text(m.codigo ?: "Todavía en el vehículo", style = MaterialTheme.typography.bodySmall, color = Muted)
        }
        Etiqueta(etiqueta, fondo, color)
    }
}
