package smre.cdl.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.ExitToApp
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import smre.cdl.data.prefs.SesionCdl
import smre.cdl.ui.components.formatearHora
import smre.cdl.ui.maletas.EscanerQr
import smre.cdl.ui.theme.Gold
import smre.cdl.ui.theme.Green
import smre.cdl.ui.theme.Muted
import smre.cdl.ui.theme.Navy
import smre.cdl.ui.theme.NavyLight
import smre.cdl.ui.theme.Red

/** Pantalla principal del operador: dos fases bien separadas y escáner rápido. */
@Composable
fun EscanearScreen(vm: CdlViewModel, sesion: SesionCdl) {
    val cargando by vm.cargando.collectAsState()
    val error by vm.error.collectAsState()
    val resultado by vm.resultado.collectAsState()
    val historial by vm.historial.collectAsState()
    val modo by vm.modo.collectAsState()

    var escanerAbierto by remember { mutableStateOf(false) }
    var codigoManual by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()

    val permisos = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { /* El escáner y el GPS avisan si falta algún permiso. */ }

    LaunchedEffect(Unit) {
        permisos.launch(
            arrayOf(
                Manifest.permission.CAMERA,
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION,
            ),
        )
    }

    fun procesar(valor: String) {
        scope.launch { vm.escanear(payload = valor) }
    }

    if (escanerAbierto) {
        EscanerQr(
            onCodigo = { valor ->
                escanerAbierto = false
                procesar(valor)
            },
            onCerrar = { escanerAbierto = false },
        )
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Navy, NavyLight, Color(0xFFF4F6FA))))
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
    ) {
        // ------------------------------------------------------------ cabecera
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(44.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(Gold),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.QrCodeScanner, null, tint = Navy, modifier = Modifier.size(24.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("SMRE CDL", color = Gold, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                Text(sesion.nombre, color = Color.White, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            Column(horizontalAlignment = Alignment.End) {
                Text("LÍNEA ${sesion.linea}", color = Gold, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                Box(
                    Modifier
                        .size(38.dp)
                        .clip(CircleShape)
                        .background(Color(0x33FFFFFF))
                        .clickable { scope.launch { vm.cerrarSesion() } },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Filled.ExitToApp, "Cerrar sesión", tint = Color.White, modifier = Modifier.size(18.dp))
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(
            "Circunscripción ${sesion.circunscripcion} · carnet ${sesion.carnet}",
            color = Color(0xFFB9C6DA),
            style = MaterialTheme.typography.bodySmall,
        )
        Spacer(Modifier.height(18.dp))

        // --------------------------------------------------------------- fases
        Text(
            "FASE DE TRABAJO",
            color = Color(0xFFB9C6DA),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Bold,
        )
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            ModoCard(
                titulo = "Registro",
                detalle = "Armado de maletas",
                seleccionado = modo == "registro",
                modifier = Modifier.weight(1f),
                onClick = { vm.seleccionarModo("registro") },
            )
            ModoCard(
                titulo = "Despacho",
                detalle = "Salida + en camino",
                seleccionado = modo == "despacho",
                modifier = Modifier.weight(1f),
                onClick = { vm.seleccionarModo("despacho") },
            )
        }
        Spacer(Modifier.height(14.dp))

        // -------------------------------------------------------------- escanear
        Box(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(if (cargando) Color(0xFFB9C4D6) else Gold)
                .clickable(enabled = !cargando) { escanerAbierto = true }
                .padding(vertical = 18.dp),
            contentAlignment = Alignment.Center,
        ) {
            if (cargando) {
                CircularProgressIndicator(color = Navy, strokeWidth = 3.dp, modifier = Modifier.size(22.dp))
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.QrCodeScanner, null, tint = Navy, modifier = Modifier.size(22.dp))
                    Spacer(Modifier.width(10.dp))
                    Text(
                        if (modo == "registro") "Escanear maleta (registro)" else "Escanear maleta (despacho)",
                        color = Navy,
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
        Spacer(Modifier.height(12.dp))

        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(1.dp)
                    .weight(1f)
                    .background(Color(0xFFD7DEEA)),
            )
            Text("   o escriba el código   ", color = Muted, style = MaterialTheme.typography.labelSmall)
            Box(
                Modifier
                    .size(1.dp)
                    .weight(1f)
                    .background(Color(0xFFD7DEEA)),
            )
        }
        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f)) {
                CampoLigero("Código de maleta", codigoManual) { codigoManual = it.trim().uppercase() }
            }
            Spacer(Modifier.width(8.dp))
            Box(
                Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(Navy)
                    .clickable(enabled = codigoManual.isNotBlank() && !cargando) {
                        procesar(codigoManual)
                        codigoManual = ""
                    }
                    .padding(horizontal = 16.dp, vertical = 16.dp),
            ) {
                Text("Validar", color = Color.White, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
            }
        }

        if (error != null) {
            Spacer(Modifier.height(12.dp))
            ResultadoCard(
                titulo = "No se pudo completar",
                mensaje = error.orEmpty(),
                exitoso = false,
                detalle = null,
            )
        }

        resultado?.let { r ->
            Spacer(Modifier.height(12.dp))
            ResultadoCard(
                titulo = when (r.tipo) {
                    "registro" -> "Maleta registrada"
                    "salida_cdl" -> "Salida del CDL registrada"
                    "en_camino" -> "Maleta en camino"
                    "duplicado" -> "Maleta ya registrada"
                    else -> "Resultado del escaneo"
                },
                mensaje = r.mensaje,
                exitoso = r.exitoso,
                detalle = buildString {
                    append(r.codigo)
                    r.distanciaMetros?.let { append(" · $it m del CDL") }
                    append(" · ${formatearHora(r.hora)}")
                },
            )
        }

        if (historial.isNotEmpty()) {
            Spacer(Modifier.height(20.dp))
            Text("ÚLTIMOS ESCANEOS", color = Muted, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            historial.take(10).forEach { item ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(if (item.exitoso) Green else Red),
                    )
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(item.codigo, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
                        Text(item.mensaje, style = MaterialTheme.typography.bodySmall, color = Muted, maxLines = 1)
                    }
                    Text(formatearHora(item.hora), style = MaterialTheme.typography.labelSmall, color = Muted)
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun ModoCard(
    titulo: String,
    detalle: String,
    seleccionado: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Column(
        modifier
            .clip(RoundedCornerShape(16.dp))
            .background(if (seleccionado) Color.White else Color(0x22FFFFFF))
            .border(
                if (seleccionado) 2.dp else 1.dp,
                if (seleccionado) Gold else Color(0x44FFFFFF),
                RoundedCornerShape(16.dp),
            )
            .clickable(onClick = onClick)
            .padding(14.dp),
    ) {
        Text(
            titulo,
            style = MaterialTheme.typography.titleMedium,
            color = if (seleccionado) Navy else Color.White,
            fontWeight = FontWeight.Bold,
        )
        Spacer(Modifier.height(4.dp))
        Text(
            detalle,
            style = MaterialTheme.typography.bodySmall,
            color = if (seleccionado) Muted else Color(0xFFB9C6DA),
        )
    }
}

@Composable
private fun CampoLigero(
    etiqueta: String,
    valor: String,
    onValor: (String) -> Unit,
) {
    OutlinedTextField(
        value = valor,
        onValueChange = onValor,
        label = { Text(etiqueta) },
        singleLine = true,
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Navy,
            focusedLabelColor = Navy,
            cursorColor = Navy,
            unfocusedContainerColor = Color.White,
            focusedContainerColor = Color.White,
        ),
    )
}

@Composable
private fun ResultadoCard(
    titulo: String,
    mensaje: String,
    exitoso: Boolean,
    detalle: String?,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Color.White)
            .border(1.dp, if (exitoso) Color(0xFFBBE6C8) else Color(0xFFF4C7C7), RoundedCornerShape(16.dp))
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(34.dp)
                    .clip(CircleShape)
                    .background(if (exitoso) Color(0xFFE8F5EC) else Color(0xFFFDECEC)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (exitoso) Icons.Filled.CheckCircle else Icons.Filled.ErrorOutline,
                    null,
                    tint = if (exitoso) Green else Red,
                    modifier = Modifier.size(19.dp),
                )
            }
            Spacer(Modifier.width(10.dp))
            Text(titulo, style = MaterialTheme.typography.titleMedium, color = Navy, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(10.dp))
        Text(mensaje, style = MaterialTheme.typography.bodyMedium, color = Color(0xFF334155), textAlign = TextAlign.Start)
        if (!detalle.isNullOrBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(detalle, style = MaterialTheme.typography.labelSmall, color = Muted)
        }
    }
}
