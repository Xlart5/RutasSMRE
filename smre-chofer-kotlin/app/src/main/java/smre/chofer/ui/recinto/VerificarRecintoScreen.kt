package smre.chofer.ui.recinto

import android.Manifest
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.components.CampoTexto
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import java.io.File

private const val MAX_FOTOS = 5

private fun etiquetaEstado(estado: String) = when (estado) {
    "habilitado" -> "Habilitado"
    "observado" -> "Observado (no cumple)"
    "depurado" -> "Depurado"
    else -> "Pendiente de verificación"
}

/**
 * El notario revisa su recinto en el lugar: marca cada condición, saca fotos
 * y envía el resultado con su posición GPS (debe estar a menos del radio
 * configurado, 300 m por defecto).
 */
@Composable
fun VerificarRecintoScreen(vm: AppViewModel, onCerrar: () -> Unit) {
    val ui by vm.verificacionUi.collectAsState()
    val contexto = LocalContext.current

    val marcas = remember { mutableStateMapOf<String, Boolean>() }
    var cumple by remember { mutableStateOf<Boolean?>(null) }
    var observaciones by remember { mutableStateOf("") }
    val fotos = remember { mutableStateListOf<File>() }
    var fotoPendiente by remember { mutableStateOf<File?>(null) }

    LaunchedEffect(Unit) { vm.cargarMiRecinto() }
    BackHandler(onBack = onCerrar)

    val datos = ui.datos
    val recinto = datos?.recinto
    val checklist = datos?.checklist.orEmpty()
    // El resultado sugerido sale de la lista; el notario puede cambiarlo.
    val todasCumplen = checklist.isNotEmpty() && checklist.all { marcas[it.clave] == true }
    val resultado = cumple ?: todasCumplen

    val camara = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val f = fotoPendiente
        if (ok && f != null && f.length() > 0) fotos.add(f) else f?.delete()
        fotoPendiente = null
    }
    fun tomarFoto() {
        val archivo = File(contexto.cacheDir, "verificacion-${System.currentTimeMillis()}.jpg")
        val uri: Uri = FileProvider.getUriForFile(contexto, "${contexto.packageName}.fileprovider", archivo)
        fotoPendiente = archivo
        camara.launch(uri)
    }
    val permisoCamara = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) tomarFoto()
    }
    val permisoGps = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { concedidos ->
        if (concedidos.values.any { it }) {
            vm.enviarVerificacion(checklist.associate { it.clave to (marcas[it.clave] == true) }, resultado, observaciones, fotos.toList())
        }
    }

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
            IconButton(onClick = onCerrar) {
                Icon(Icons.Filled.ArrowBack, "Volver", tint = Color.White)
            }
            Text(
                "Verificar mi recinto",
                style = MaterialTheme.typography.titleLarge,
                color = Color.White,
                fontWeight = FontWeight.Bold,
            )
        }

        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (ui.cargando && datos == null) {
                Text("Cargando su recinto…", color = Muted)
            }
            ui.error?.let { Aviso(it, tipo = "error") }
            ui.resultado?.let { Aviso(it, tipo = "ok") }

            if (datos != null && recinto == null) {
                Aviso(
                    "Todavía no tiene un recinto asignado. El TED se lo asignará antes de la verificación.",
                    tipo = "alerta",
                )
            }

            if (recinto != null) {
                Tarjeta {
                    Text(recinto.nombre, style = MaterialTheme.typography.titleMedium, color = Ink)
                    Text(
                        listOfNotNull(recinto.codigo, recinto.municipio).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = Muted,
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        "Estado: ${etiquetaEstado(recinto.estado)}",
                        style = MaterialTheme.typography.labelLarge,
                        color = Navy,
                    )
                    if (datos.misMesas.isNotEmpty()) {
                        Text(
                            "Usted lleva ${datos.misMesas.size} ${if (datos.misMesas.size == 1) "maleta" else "maletas"} a este recinto",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Ink,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                    datos.ultimaCumple?.let { ok ->
                        Text(
                            "Su última verificación: ${if (ok) "cumple" else "no cumple"}",
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "Debe estar a menos de ${datos.radioMetros} m del recinto para enviar la verificación.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Muted,
                    )
                }

                if (recinto.estado == "depurado") {
                    Aviso("Este recinto fue depurado: ya no se verifica.", tipo = "error")
                } else {
                    Tarjeta {
                        Text("Condiciones del recinto", style = MaterialTheme.typography.titleMedium, color = Ink)
                        Text(
                            "Marque las que se cumplen",
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )
                        Spacer(Modifier.height(6.dp))
                        checklist.forEach { c ->
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        marcas[c.clave] = marcas[c.clave] != true
                                        cumple = null
                                    }
                                    .padding(vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Checkbox(
                                    checked = marcas[c.clave] == true,
                                    onCheckedChange = {
                                        marcas[c.clave] = it
                                        cumple = null
                                    },
                                    colors = CheckboxDefaults.colors(checkedColor = Navy),
                                )
                                Text(c.texto, style = MaterialTheme.typography.bodyMedium, color = Ink)
                            }
                        }
                    }

                    Tarjeta {
                        Text("Resultado", style = MaterialTheme.typography.titleMedium, color = Ink)
                        Spacer(Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            val opcion = @Composable { valor: Boolean, texto: String ->
                                if (resultado == valor) {
                                    BotonPrincipal(
                                        texto = texto,
                                        onClick = { cumple = valor },
                                        color = if (valor) Color(0xFF15803D) else Color(0xFFB91C1C),
                                        modifier = Modifier.weight(1f),
                                    )
                                } else {
                                    BotonSecundario(texto = texto, onClick = { cumple = valor }, modifier = Modifier.weight(1f))
                                }
                            }
                            opcion(true, "Cumple")
                            opcion(false, "No cumple")
                        }
                        if (!resultado) {
                            Spacer(Modifier.height(6.dp))
                            Text(
                                "El recinto quedará observado y el TED decidirá si se depura.",
                                style = MaterialTheme.typography.bodySmall,
                                color = Muted,
                            )
                        }
                        Spacer(Modifier.height(10.dp))
                        CampoTexto(
                            valor = observaciones,
                            onValorCambio = { observaciones = it },
                            etiqueta = "Observaciones",
                            placeholder = if (resultado) "Opcional" else "Describa qué falla",
                            lineas = 3,
                            maxCaracteres = 1000,
                        )
                    }

                    Tarjeta {
                        Text("Fotos (${fotos.size}/$MAX_FOTOS)", style = MaterialTheme.typography.titleMedium, color = Ink)
                        Spacer(Modifier.height(8.dp))
                        if (fotos.isNotEmpty()) {
                            Row(
                                Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                fotos.forEach { f ->
                                    Miniatura(f) { fotos.remove(f); f.delete() }
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                        }
                        BotonSecundario(
                            texto = "Tomar foto",
                            icono = Icons.Filled.CameraAlt,
                            habilitado = fotos.size < MAX_FOTOS,
                            onClick = { permisoCamara.launch(Manifest.permission.CAMERA) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    if (!resultado && observaciones.isBlank()) {
                        Aviso("Escriba en observaciones qué no cumple el recinto.", tipo = "alerta")
                    }
                    BotonPrincipal(
                        texto = if (ui.enviando) "Enviando…" else "Enviar verificación",
                        cargando = ui.enviando,
                        habilitado = !ui.enviando && (resultado || observaciones.isNotBlank()),
                        onClick = {
                            permisoGps.launch(
                                arrayOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION,
                                ),
                            )
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(24.dp))
                }
            }
        }
    }
}

@Composable
private fun Miniatura(archivo: File, onQuitar: () -> Unit) {
    // Miniatura reducida para no cargar la foto completa en memoria.
    val imagen = remember(archivo) {
        BitmapFactory.decodeFile(archivo.absolutePath, BitmapFactory.Options().apply { inSampleSize = 8 })
            ?.asImageBitmap()
    }
    Box(
        Modifier
            .size(86.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(Color(0xFFE2E8F0)),
    ) {
        if (imagen != null) {
            Image(imagen, "Foto del recinto", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
        IconButton(
            onClick = onQuitar,
            modifier = Modifier
                .align(Alignment.TopEnd)
                .size(28.dp)
                .background(Color(0x99000000), RoundedCornerShape(14.dp)),
        ) {
            Icon(Icons.Filled.Close, "Quitar foto", tint = Color.White, modifier = Modifier.size(16.dp))
        }
    }
}
