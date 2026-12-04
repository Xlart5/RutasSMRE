package smre.cdl.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import smre.cdl.data.prefs.SesionCdl
import smre.cdl.ui.components.SeccionTitulo
import smre.cdl.ui.components.formatearHora
import smre.cdl.ui.maletas.EscanerQr
import smre.cdl.ui.theme.Gold
import smre.cdl.ui.theme.Green
import smre.cdl.ui.theme.GreenSoft
import smre.cdl.ui.theme.Ink
import smre.cdl.ui.theme.Ink2
import smre.cdl.ui.theme.Line
import smre.cdl.ui.theme.LineStrong
import smre.cdl.ui.theme.Muted
import smre.cdl.ui.theme.Navy
import smre.cdl.ui.theme.Red
import smre.cdl.ui.theme.RedSoft

/**
 * Pantalla del operador del CDL. Lo más usado (elegir la fase y escanear)
 * queda arriba y grande; el resultado se anuncia al lector de pantalla y el
 * historial queda debajo para revisar sin perder el ritmo.
 */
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

    fun validarManual() {
        if (codigoManual.isBlank() || cargando) return
        procesar(codigoManual)
        codigoManual = ""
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
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState()),
    ) {
        // ------------------------------------------------------- encabezado
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(bottomStart = 24.dp, bottomEnd = 24.dp))
                .background(Navy)
                .statusBarsPadding()
                .padding(start = 16.dp, end = 8.dp, top = 12.dp, bottom = 20.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(42.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(Gold),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Filled.QrCodeScanner, null, tint = Navy, modifier = Modifier.size(23.dp))
                }
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        sesion.nombre,
                        color = Color.White,
                        style = MaterialTheme.typography.titleLarge,
                    )
                    Text(
                        "Línea ${sesion.linea} · circunscripción ${sesion.circunscripcion}",
                        color = Color(0xFFB9C6DC),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
                IconButton(onClick = { scope.launch { vm.cerrarSesion() } }, modifier = Modifier.size(48.dp)) {
                    Icon(
                        Icons.AutoMirrored.Filled.ExitToApp,
                        contentDescription = "Cerrar sesión",
                        tint = Color.White,
                    )
                }
            }

            Spacer(Modifier.height(18.dp))
            Text("Fase de trabajo", color = Color(0xFFB9C6DC), style = MaterialTheme.typography.labelMedium)
            Spacer(Modifier.height(8.dp))
            Row(
                Modifier
                    .padding(end = 8.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color(0x1FFFFFFF))
                    .padding(4.dp)
                    .selectableGroup(),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                OpcionFase(
                    titulo = "Registro",
                    detalle = "Armado de maletas",
                    seleccionado = modo == "registro",
                    modifier = Modifier.weight(1f),
                    onClick = { vm.seleccionarModo("registro") },
                )
                OpcionFase(
                    titulo = "Despacho",
                    detalle = "Salida y en camino",
                    seleccionado = modo == "despacho",
                    modifier = Modifier.weight(1f),
                    onClick = { vm.seleccionarModo("despacho") },
                )
            }
        }

        Column(Modifier.padding(16.dp)) {
            // ----------------------------------------------------- escanear
            Surface(
                onClick = { escanerAbierto = true },
                enabled = !cargando,
                shape = RoundedCornerShape(14.dp),
                color = if (cargando) Color(0xFFE2E8F0) else Gold,
                modifier = Modifier.fillMaxWidth().heightIn(min = 64.dp),
            ) {
                Row(
                    Modifier.padding(horizontal = 18.dp, vertical = 16.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (cargando) {
                        CircularProgressIndicator(color = Navy, strokeWidth = 2.5.dp, modifier = Modifier.size(22.dp))
                        Spacer(Modifier.width(12.dp))
                        Text("Validando…", color = Navy, style = MaterialTheme.typography.titleMedium)
                    } else {
                        Icon(Icons.Filled.QrCodeScanner, null, tint = Navy, modifier = Modifier.size(26.dp))
                        Spacer(Modifier.width(12.dp))
                        Text(
                            if (modo == "registro") "Escanear para registrar" else "Escanear para despachar",
                            color = Navy,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
            Text(
                "Si el código QR no se lee, escríbalo:",
                color = Muted,
                style = MaterialTheme.typography.bodyMedium,
            )
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = codigoManual,
                    onValueChange = { codigoManual = it.trim().uppercase() },
                    label = { Text("Código de maleta") },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f),
                    keyboardOptions = KeyboardOptions(
                        capitalization = KeyboardCapitalization.Characters,
                        imeAction = ImeAction.Done,
                    ),
                    keyboardActions = KeyboardActions(onDone = { validarManual() }),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = Navy,
                        unfocusedBorderColor = LineStrong,
                        focusedLabelColor = Navy,
                        cursorColor = Navy,
                        unfocusedContainerColor = Color.White,
                        focusedContainerColor = Color.White,
                    ),
                )
                Spacer(Modifier.width(8.dp))
                val habilitado = codigoManual.isNotBlank() && !cargando
                Surface(
                    onClick = { validarManual() },
                    enabled = habilitado,
                    shape = RoundedCornerShape(12.dp),
                    color = if (habilitado) Navy else Color(0xFFE2E8F0),
                    modifier = Modifier.padding(top = 8.dp).heightIn(min = 56.dp),
                ) {
                    Box(Modifier.padding(horizontal = 18.dp, vertical = 17.dp), contentAlignment = Alignment.Center) {
                        Text(
                            "Validar",
                            color = if (habilitado) Color.White else Muted,
                            style = MaterialTheme.typography.labelLarge,
                        )
                    }
                }
            }

            // ---------------------------------------------------- resultado
            Box(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                Column {
                    if (error != null) {
                        Spacer(Modifier.height(16.dp))
                        ResultadoCard(
                            titulo = "No se pudo completar",
                            mensaje = error.orEmpty(),
                            exitoso = false,
                            detalle = null,
                        )
                    }
                    resultado?.let { r ->
                        Spacer(Modifier.height(16.dp))
                        ResultadoCard(
                            titulo = when (r.tipo) {
                                "registro" -> "Maleta registrada"
                                "salida_cdl" -> "Salida del CDL registrada"
                                "en_camino" -> "Maleta en camino"
                                "duplicado" -> "Esta maleta ya estaba registrada"
                                else -> "Resultado del escaneo"
                            },
                            mensaje = r.mensaje,
                            exitoso = r.exitoso,
                            detalle = buildString {
                                append(r.codigo)
                                r.distanciaMetros?.let { append(" · a $it m del CDL") }
                                append(" · ${formatearHora(r.hora)}")
                            },
                        )
                    }
                }
            }

            // ---------------------------------------------------- historial
            if (historial.isEmpty() && resultado == null && error == null) {
                Spacer(Modifier.height(28.dp))
                Text(
                    "Los escaneos de este turno aparecerán aquí, con la hora y el resultado de cada maleta.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            }
            if (historial.isNotEmpty()) {
                Spacer(Modifier.height(20.dp))
                SeccionTitulo("Últimos escaneos")
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = Color.White,
                    border = BorderStroke(1.dp, Line),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(horizontal = 14.dp, vertical = 4.dp)) {
                        historial.take(10).forEachIndexed { i, item ->
                            if (i > 0) Box(Modifier.fillMaxWidth().height(1.dp).background(Line))
                            Row(
                                Modifier.fillMaxWidth().padding(vertical = 11.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(
                                    if (item.exitoso) Icons.Filled.CheckCircle else Icons.Filled.ErrorOutline,
                                    contentDescription = if (item.exitoso) "Correcto" else "Con error",
                                    tint = if (item.exitoso) Green else Red,
                                    modifier = Modifier.size(18.dp),
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(item.codigo, style = MaterialTheme.typography.titleMedium, color = Ink)
                                    Text(item.mensaje, style = MaterialTheme.typography.bodySmall, color = Muted, maxLines = 1)
                                }
                                Text(formatearHora(item.hora), style = MaterialTheme.typography.labelMedium, color = Muted)
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(24.dp))
        }
    }
}

@Composable
private fun OpcionFase(
    titulo: String,
    detalle: String,
    seleccionado: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Column(
        modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (seleccionado) Color.White else Color.Transparent)
            .selectable(selected = seleccionado, onClick = onClick, role = Role.RadioButton)
            .heightIn(min = 56.dp)
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Text(
            titulo,
            style = MaterialTheme.typography.titleMedium,
            color = if (seleccionado) Navy else Color.White,
            fontWeight = if (seleccionado) FontWeight.Bold else FontWeight.SemiBold,
        )
        Text(
            detalle,
            style = MaterialTheme.typography.bodySmall,
            color = if (seleccionado) Muted else Color(0xFFB9C6DC),
        )
    }
}

@Composable
private fun ResultadoCard(
    titulo: String,
    mensaje: String,
    exitoso: Boolean,
    detalle: String?,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = Color.White,
        border = BorderStroke(1.dp, if (exitoso) Color(0xFFBBE6C8) else Color(0xFFF4C7C7)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(if (exitoso) GreenSoft else RedSoft),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        if (exitoso) Icons.Filled.CheckCircle else Icons.Filled.ErrorOutline,
                        null,
                        tint = if (exitoso) Green else Red,
                        modifier = Modifier.size(20.dp),
                    )
                }
                Spacer(Modifier.width(12.dp))
                Text(titulo, style = MaterialTheme.typography.titleMedium, color = Ink, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(10.dp))
            Text(mensaje, style = MaterialTheme.typography.bodyMedium, color = Ink2)
            if (!detalle.isNullOrBlank()) {
                Spacer(Modifier.height(8.dp))
                Text(detalle, style = MaterialTheme.typography.labelMedium, color = Muted)
            }
        }
    }
}
