package smre.chofer.ui.viaje

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DirectionsBus
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.RadioButtonUnchecked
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
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.maletas.EscanerQr
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy

private fun etiqueta(estado: String?) = when (estado) {
    null -> "Sin registrar en el CDL"
    "registrada" -> "Por escanear"
    "en_custodia" -> "Por subir"
    "en_camino" -> "En el vehículo"
    "en_recinto" -> "Entregada en el recinto"
    "en_retorno" -> "De regreso"
    "en_cdl" -> "Devuelta al CDL"
    else -> estado
}

private fun lista(estado: String?) = estado != null && estado != "registrada"

/**
 * Día del despliegue: el notario ve su vehículo, su ruta y las maletas del
 * vehículo; las escanea al subirlas al bus y, cuando están todas a bordo,
 * inicia el recorrido (se enciende el GPS). Cada notario se hace cargo de
 * las suyas al bajarlas en su recinto.
 */
@Composable
fun MiViajeScreen(vm: AppViewModel, onCerrar: () -> Unit) {
    val ui by vm.viajeUi.collectAsState()
    val contexto = LocalContext.current
    var escaner by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { vm.cargarMiViaje() }
    BackHandler(onBack = { if (escaner) escaner = false else onCerrar() })

    val permisoCamara = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) escaner = true
    }
    val permisoGps = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        if (r.values.any { it }) vm.iniciarViaje()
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
            Text("Mi viaje", style = MaterialTheme.typography.titleLarge, color = Color.White, fontWeight = FontWeight.Bold)
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (ui.cargando && v == null) Text("Cargando su viaje…", color = Muted)
            ui.error?.let { Aviso(it, tipo = "error") }
            ui.aviso?.let { Aviso(it, tipo = "ok") }
            if (v == null) return@Column

            // ------------------------------------------------------- vehículo
            Tarjeta {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).background(Gold.copy(alpha = 0.25f)),
                        contentAlignment = Alignment.Center,
                    ) { Icon(Icons.Filled.DirectionsBus, null, tint = Navy) }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            v.placa?.let { "Vehículo $it" } ?: "Sin vehículo asignado",
                            style = MaterialTheme.typography.titleMedium,
                            color = Ink,
                        )
                        Text(
                            listOfNotNull(v.vehiculo, v.color).joinToString(" · ").ifBlank { "La UGLE aún no le asignó vehículo" },
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )
                    }
                }
                if (v.chofer != null) {
                    Spacer(Modifier.height(10.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Chofer: ${v.chofer}", style = MaterialTheme.typography.bodyMedium, color = Ink, modifier = Modifier.weight(1f))
                        v.telefonoChofer?.let { tel ->
                            IconButton(onClick = {
                                contexto.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$tel")))
                            }) { Icon(Icons.Filled.Phone, "Llamar al chofer", tint = Navy) }
                        }
                    }
                }
                v.cdl?.let {
                    Text("Sale de: $it", style = MaterialTheme.typography.bodySmall, color = Muted)
                }
            }

            // ------------------------------------------------------- ruta
            if (v.paradas.isNotEmpty()) {
                Tarjeta {
                    Text("Recorrido", style = MaterialTheme.typography.titleMedium, color = Ink)
                    Spacer(Modifier.height(6.dp))
                    v.paradas.forEach { p ->
                        Row(Modifier.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                Modifier.size(26.dp).clip(CircleShape).background(if (p.esMia) Gold else Color(0xFFE2E8F0)),
                                contentAlignment = Alignment.Center,
                            ) { Text("${p.orden}", color = Navy, fontWeight = FontWeight.Bold) }
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(
                                    p.recinto + if (p.esMia) "  ·  SU PARADA" else "",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Ink,
                                    fontWeight = if (p.esMia) FontWeight.Bold else FontWeight.Normal,
                                )
                                Text(
                                    listOfNotNull(p.municipio, p.etaMinutos?.let { "~$it min desde el CDL" }).joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Muted,
                                )
                            }
                        }
                    }
                }
            }

            // ------------------------------------------------------- maletas
            val listas = v.maletas.count { lista(it.estado) }
            Tarjeta {
                Text("Maletas del vehículo", style = MaterialTheme.typography.titleMedium, color = Ink)
                Text(
                    "$listas de ${v.maletas.size} subidas al vehículo",
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                )
                Spacer(Modifier.height(8.dp))
                LinearProgressIndicator(
                    progress = { if (v.maletas.isEmpty()) 0f else listas / v.maletas.size.toFloat() },
                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                    color = Navy,
                )
                Spacer(Modifier.height(8.dp))
                v.maletas.forEach { FilaMaleta(it) }
                if (!v.iniciado) {
                    Spacer(Modifier.height(10.dp))
                    BotonSecundario(
                        texto = if (ui.trabajando) "Procesando…" else "Escanear maletas al subir",
                        icono = Icons.Filled.QrCodeScanner,
                        habilitado = !ui.trabajando,
                        onClick = {
                            val concedido = ContextCompat.checkSelfPermission(contexto, Manifest.permission.CAMERA) ==
                                PackageManager.PERMISSION_GRANTED
                            if (concedido) escaner = true else permisoCamara.launch(Manifest.permission.CAMERA)
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            // ------------------------------------------------------- iniciar
            if (v.iniciado) {
                Aviso("Recorrido iniciado: su posición se envía al centro de monitoreo.", tipo = "ok")
            } else {
                v.motivo?.let { Aviso(it, tipo = "alerta") }
                BotonPrincipal(
                    texto = if (ui.trabajando) "Iniciando…" else "Iniciar recorrido",
                    icono = Icons.Filled.PlayArrow,
                    cargando = ui.trabajando,
                    habilitado = v.puedeIniciar && !ui.trabajando,
                    onClick = {
                        permisoGps.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Se habilita cuando todas las maletas del vehículo están a bordo y usted está en el CDL. Al iniciar se enciende el GPS.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                )
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun FilaMaleta(m: MaletaViaje) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(
            if (lista(m.estado)) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
            null,
            tint = if (lista(m.estado)) Color(0xFF15803D) else Muted,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text("Maleta ${m.mesa}", style = MaterialTheme.typography.bodyMedium, color = Ink, fontWeight = FontWeight.Bold)
            Text(m.codigo ?: "Por escanear", style = MaterialTheme.typography.bodySmall, color = Muted)
        }
        Text(etiqueta(m.estado), style = MaterialTheme.typography.labelMedium, color = if (lista(m.estado)) Color(0xFF15803D) else Muted)
    }
}
