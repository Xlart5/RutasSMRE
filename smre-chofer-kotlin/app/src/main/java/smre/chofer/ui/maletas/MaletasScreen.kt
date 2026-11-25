package smre.chofer.ui.maletas

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import org.json.JSONObject
import smre.chofer.data.Catalogos
import smre.chofer.data.Lugar
import smre.chofer.data.texto
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.components.CampoSeleccion
import smre.chofer.ui.components.CampoTexto
import smre.chofer.ui.components.Encabezado
import smre.chofer.ui.components.Etiqueta
import smre.chofer.ui.components.FilaInfo
import smre.chofer.ui.components.SeccionTitulo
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
import smre.chofer.ui.theme.Line
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import smre.chofer.ui.theme.Red
import smre.chofer.ui.theme.RedSoft

private val CADENA = listOf(
    "registrada" to "Registrada",
    "en_custodia" to "En custodia",
    "en_camino" to "En camino",
    "en_recinto" to "En recinto",
    "en_retorno" to "En retorno",
    "en_cdl" to "En CDL",
)

@Composable
fun MaletasScreen(vm: AppViewModel) {
    val ui by vm.maletaUi.collectAsState()
    val stats by vm.stats.collectAsState()
    val context = LocalContext.current

    var codigoManual by remember { mutableStateOf("") }
    var mostrarManual by remember { mutableStateOf(false) }
    var mostrarEscaner by remember { mutableStateOf(false) }
    var avisoCamara by remember { mutableStateOf<String?>(null) }
    var transporte by remember { mutableStateOf("bus") }

    LaunchedEffect(Unit) { vm.cargarLugares() }

    val permisoCamara = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { concedido ->
        if (concedido) {
            avisoCamara = null
            mostrarEscaner = true
        } else {
            avisoCamara = "Se necesita permiso de cámara para escanear el QR."
        }
    }

    fun abrirEscaner() {
        avisoCamara = null
        val concedido = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA,
        ) == PackageManager.PERMISSION_GRANTED
        if (concedido) mostrarEscaner = true
        else permisoCamara.launch(Manifest.permission.CAMERA)
    }

    val validacion = ui.validacion
    val maleta = validacion?.optJSONObject("maleta")
    val siguiente = validacion?.texto("siguienteEvento").orEmpty()
    val puedeAvanzar = validacion?.optBoolean("puedeAvanzar", false) == true
    val cdlSeleccionado = ui.cdls.firstOrNull { it.id == ui.cdlId }
    val recintoSeleccionado = ui.recintos.firstOrNull { it.codigo == ui.recintoCodigo }

    if (mostrarEscaner) {
        EscanerQr(
            onCodigo = { valor ->
                mostrarEscaner = false
                codigoManual = ""
                vm.procesarEscaneo(valor)
            },
            onCerrar = { mostrarEscaner = false },
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(
            start = 18.dp,
            end = 18.dp,
            bottom = 26.dp,
        ),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Encabezado(
                titulo = "Maletas electorales",
                subtitulo = "Cadena de custodia con geocerca de 300 m",
            )
        }

        avisoCamara?.let { item { Aviso(it, tipo = "alerta") } }
        ui.error?.let { item { Aviso(it, tipo = "error") } }
        ui.aviso?.let { item { Aviso(it, tipo = "ok") } }

        if (validacion == null) {
            item {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(Navy)
                        .padding(18.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier
                                .size(44.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(Color(0x22FFFFFF)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                Icons.Filled.QrCodeScanner,
                                null,
                                tint = Gold,
                                modifier = Modifier.size(24.dp),
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(
                                "Escanear maleta",
                                style = MaterialTheme.typography.titleMedium,
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                "El primer escaneo en el CDL la registra; el segundo la saca del CDL.",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFFB9C6DA),
                            )
                        }
                    }
                    Spacer(Modifier.height(14.dp))
                    Surface(
                        onClick = { abrirEscaner() },
                        enabled = !ui.cargando,
                        modifier = Modifier.fillMaxWidth().height(64.dp),
                        shape = RoundedCornerShape(18.dp),
                        color = if (ui.cargando) Color(0xFF4A5A72) else Gold,
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(
                                Icons.Filled.CameraAlt,
                                null,
                                tint = Navy,
                                modifier = Modifier.size(26.dp),
                            )
                            Spacer(Modifier.width(12.dp))
                            Text(
                                if (ui.cargando) "Validando QR…" else "Abrir escáner",
                                style = MaterialTheme.typography.titleMedium,
                                color = Navy,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.weight(1f),
                            )
                            Icon(Icons.Filled.ChevronRight, null, tint = Navy)
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(6.dp).clip(CircleShape).background(Green))
                        Spacer(Modifier.width(7.dp))
                        Text(
                            "${stats.maletasPendientes} evento(s) en cola local · " +
                                "${ui.recintos.size} recintos cargados",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFFB9C6DA),
                        )
                    }
                }
            }

            item {
                Tarjeta {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "Punto de control",
                            style = MaterialTheme.typography.titleMedium,
                            color = Ink,
                            modifier = Modifier.weight(1f),
                        )
                        Etiqueta("Radio 300 m", GoldSoft, Color(0xFF8A6D0B))
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "Seleccione el CDL donde está y el recinto destino. La app envía la " +
                            "ubicación real; el servidor rechaza el cambio si está fuera del radio.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Muted,
                    )
                    Spacer(Modifier.height(12.dp))

                    CampoSeleccion(
                        etiqueta = "CDL actual",
                        valor = cdlSeleccionado?.titulo.orEmpty(),
                        opciones = ui.cdls.map { it.titulo },
                        onSeleccionar = { titulo ->
                            ui.cdls.firstOrNull { it.titulo == titulo }?.let {
                                vm.seleccionarCdl(it.id)
                            }
                        },
                        habilitado = ui.cdls.isNotEmpty(),
                        placeholder = if (ui.cargandoLugares) {
                            "Cargando CDL…"
                        } else {
                            "No hay CDL cargado"
                        },
                    )

                    Spacer(Modifier.height(12.dp))
                    SelectorRecinto(
                        recintos = ui.recintos,
                        seleccionado = recintoSeleccionado,
                        codigoSeleccionado = ui.recintoCodigo,
                        onSeleccionar = { vm.seleccionarRecinto(it) },
                    )

                    if (ui.cdls.isEmpty() && !ui.cargandoLugares) {
                        Spacer(Modifier.height(10.dp))
                        Aviso(
                            "No se pudo cargar el catálogo. Sin CDL no se puede registrar la maleta.",
                            tipo = "alerta",
                        )
                    }

                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        BotonSecundario(
                            texto = if (ui.cargandoLugares) "Actualizando…" else "Actualizar catálogo",
                            onClick = { vm.cargarLugares(forzar = true) },
                            icono = Icons.Filled.Refresh,
                            habilitado = !ui.cargandoLugares,
                            modifier = Modifier.weight(1f),
                        )
                        BotonSecundario(
                            texto = if (mostrarManual) "Ocultar manual" else "Código manual",
                            onClick = { mostrarManual = !mostrarManual },
                            icono = Icons.Filled.Edit,
                            modifier = Modifier.weight(1f),
                        )
                    }

                    if (mostrarManual) {
                        Spacer(Modifier.height(12.dp))
                        CampoTexto(
                            valor = codigoManual,
                            onValorCambio = { codigoManual = it.uppercase() },
                            etiqueta = "Código impreso en la maleta",
                            placeholder = "SMRE-MAL-2026-XXXXXXXX",
                            maxCaracteres = 60,
                        )
                        Spacer(Modifier.height(10.dp))
                        BotonSecundario(
                            texto = "Validar código",
                            onClick = { vm.procesarEscaneo(codigoManual) },
                            icono = Icons.Filled.Search,
                            habilitado = codigoManual.isNotBlank() && !ui.cargando,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }

            item {
                SeccionTitulo("Cadena de estados")
                Tarjeta {
                    CadenaEstados(actual = null)
                    Spacer(Modifier.height(12.dp))
                    PasoMaleta("1", "Registrar en el CDL", "Primer escaneo: la maleta nace en «registrada».")
                    PasoMaleta("2", "Salir del CDL", "Segundo escaneo: pasa a «en custodia».")
                    PasoMaleta("3", "En camino / en bus", "El encargado la marca al subir al transporte.")
                    PasoMaleta("4", "Recinto y retorno", "Llegada, salida del recinto y llegada al CDL.")
                }
            }
        } else {
            item {
                val estado = maleta?.optString("estado").orEmpty()
                Tarjeta(borde = if (puedeAvanzar) Green.copy(alpha = 0.4f) else Amber.copy(alpha = 0.5f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier
                                .size(40.dp)
                                .clip(RoundedCornerShape(13.dp))
                                .background(if (puedeAvanzar) GreenSoft else AmberSoft),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                if (puedeAvanzar) Icons.Filled.CheckCircle else Icons.Filled.LocationOn,
                                null,
                                tint = if (puedeAvanzar) Green else Amber,
                                modifier = Modifier.size(22.dp),
                            )
                        }
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(
                                maleta?.optString("codigo_qr").orEmpty(),
                                style = MaterialTheme.typography.titleMedium,
                                color = Ink,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                if (estado.isBlank()) "—" else etiquetaEstado(estado),
                                style = MaterialTheme.typography.labelSmall,
                                color = Muted,
                            )
                        }
                        EstadoChip(estado)
                    }

                    Spacer(Modifier.height(12.dp))
                    val lugar = validacion.optJSONObject("lugar")
                    FilaInfo(
                        "CDL",
                        maleta?.texto("cdl_nombre").orEmpty().ifBlank { "—" },
                    )
                    FilaInfo(
                        "Recinto destino",
                        maleta?.texto("recinto_nombre").orEmpty().ifBlank {
                            recintoSeleccionado?.nombre ?: "Sin asignar"
                        },
                    )
                    FilaInfo(
                        "Lugar del paso",
                        lugar?.texto("nombre").orEmpty().ifBlank {
                            if (validacion.optString("lugarRequerido") == "recinto") {
                                "Recinto electoral"
                            } else {
                                cdlSeleccionado?.nombre ?: "CDL"
                            }
                        },
                    )
                    FilaInfo(
                        "Transporte",
                        etiquetaTransporte(maleta?.texto("transporte").orEmpty()),
                    )

                    val distancia = validacion.optInt("distanciaMetros", -1)
                    if (distancia >= 0) {
                        FilaInfo(
                            "Distancia al lugar",
                            "$distancia m",
                            valorColor = if (validacion.optBoolean("dentroDelRadio")) Green else Red,
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    if (puedeAvanzar) {
                        Aviso(
                            validacion.optString("mensaje").ifBlank { "Dentro de la geocerca." },
                            tipo = "ok",
                        )
                    } else {
                        Aviso(
                            validacion.optString("mensaje").ifBlank {
                                "El teléfono está fuera de la geocerca de 300 m."
                            },
                            tipo = "alerta",
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    CadenaEstados(actual = estado)
                }
            }

            item {
                Tarjeta {
                    Text("Siguiente paso", style = MaterialTheme.typography.titleMedium, color = Ink)
                    Spacer(Modifier.height(4.dp))
                    if (siguiente.isBlank()) {
                        Text(
                            "La cadena está completa: la maleta volvió al CDL.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )
                        Spacer(Modifier.height(12.dp))
                        Aviso("Maleta en CDL con la cadena completa.", tipo = "ok")
                    } else {
                        Text(
                            "Corresponde: ${etiquetaEvento(siguiente)}. Confirme solo si está " +
                                "en el lugar indicado.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                        )

                        if (siguiente == "en_camino") {
                            Spacer(Modifier.height(12.dp))
                            SelectorRecinto(
                                recintos = ui.recintos,
                                seleccionado = recintoSeleccionado,
                                codigoSeleccionado = ui.recintoCodigo,
                                onSeleccionar = { vm.seleccionarRecinto(it) },
                                etiqueta = "Recinto destino",
                            )
                            Spacer(Modifier.height(12.dp))
                            Text(
                                "Transporte",
                                style = MaterialTheme.typography.labelMedium,
                                color = Muted,
                            )
                            Spacer(Modifier.height(6.dp))
                            Row(
                                Modifier.horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Catalogos.transportes.forEach { (valor, etiqueta) ->
                                    val activo = transporte == valor
                                    Box(
                                        Modifier
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(if (activo) Navy else Color(0xFFF1F4F9))
                                            .clickable { transporte = valor }
                                            .padding(horizontal = 14.dp, vertical = 10.dp),
                                    ) {
                                        Text(
                                            etiqueta,
                                            style = MaterialTheme.typography.labelMedium,
                                            color = if (activo) Color.White else Navy,
                                            fontWeight = if (activo) FontWeight.Bold else FontWeight.Normal,
                                        )
                                    }
                                }
                            }
                        }

                        Spacer(Modifier.height(14.dp))
                        BotonPrincipal(
                            texto = if (ui.registrando) {
                                "Registrando…"
                            } else {
                                "Confirmar: ${etiquetaEvento(siguiente)}"
                            },
                            onClick = { vm.avanzarMaleta(transporte) },
                            cargando = ui.registrando,
                            habilitado = puedeAvanzar && !ui.registrando,
                            icono = Icons.Filled.CheckCircle,
                            color = if (puedeAvanzar) Green else Color(0xFFCBD5E1),
                        )
                        if (!puedeAvanzar) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                "El botón se habilita cuando el servidor confirma que está " +
                                    "dentro de los 300 m del lugar.",
                                style = MaterialTheme.typography.labelSmall,
                                color = Muted,
                            )
                        }
                    }

                    Spacer(Modifier.height(12.dp))
                    BotonSecundario(
                        texto = "Escanear otra maleta",
                        onClick = {
                            vm.limpiarMaleta()
                            codigoManual = ""
                        },
                        icono = Icons.Filled.QrCodeScanner,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }

        item { Spacer(Modifier.height(8.dp)) }
    }
}

@Composable
private fun CadenaEstados(actual: String?) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CADENA.forEachIndexed { indice, (clave, etiqueta) ->
            val activo = clave == actual
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .clip(CircleShape)
                        .background(
                            when {
                                activo -> Navy
                                actual != null && indice < CADENA.indexOfFirst { it.first == actual } -> GreenSoft
                                else -> Color(0xFFF1F4F9)
                            },
                        )
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                ) {
                    Text(
                        etiqueta,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (activo) Color.White else if (actual != null) Muted else Muted,
                        fontWeight = if (activo) FontWeight.Bold else FontWeight.Normal,
                    )
                }
                if (indice < CADENA.lastIndex) {
                    Box(
                        Modifier
                            .padding(horizontal = 4.dp)
                            .width(10.dp)
                            .height(1.dp)
                            .background(Line),
                    )
                }
            }
        }
    }
}

@Composable
private fun SelectorRecinto(
    recintos: List<Lugar>,
    seleccionado: Lugar?,
    codigoSeleccionado: String?,
    onSeleccionar: (String?) -> Unit,
    etiqueta: String = "Recinto destino",
) {
    var abierto by remember { mutableStateOf(false) }
    var consulta by remember { mutableStateOf("") }

    Column(Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                etiqueta,
                style = MaterialTheme.typography.labelMedium,
                color = Muted,
                modifier = Modifier.weight(1f),
            )
            if (codigoSeleccionado != null) {
                Text(
                    "Quitar",
                    style = MaterialTheme.typography.labelSmall,
                    color = Red,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { onSeleccionar(null) }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(Color.White)
                .clickable { abierto = !abierto }
                .padding(horizontal = 14.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                seleccionado?.titulo ?: codigoSeleccionado ?: "Sin asignar",
                style = MaterialTheme.typography.bodyLarge,
                color = if (seleccionado == null && codigoSeleccionado == null) Muted else Ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Icon(
                if (abierto) Icons.Filled.Close else Icons.Filled.Search,
                null,
                tint = Navy,
                modifier = Modifier.size(20.dp),
            )
        }

        if (abierto) {
            Spacer(Modifier.height(8.dp))
            CampoTexto(
                valor = consulta,
                onValorCambio = { consulta = it },
                etiqueta = "Buscar recinto",
                placeholder = "Nombre o código…",
                maxCaracteres = 60,
                sufijo = {
                    Icon(Icons.Filled.Search, null, tint = Muted, modifier = Modifier.size(18.dp))
                },
            )
            val filtrados = remember(consulta, recintos) {
                val texto = consulta.trim().lowercase()
                if (texto.isEmpty()) {
                    recintos.take(6)
                } else {
                    recintos.filter {
                        it.nombre.lowercase().contains(texto) ||
                            it.codigo.lowercase().contains(texto)
                    }.take(8)
                }
            }
            Spacer(Modifier.height(6.dp))
            if (filtrados.isEmpty()) {
                Text(
                    if (recintos.isEmpty()) {
                        "No hay recintos cargados para su circunscripción."
                    } else {
                        "Sin coincidencias. Puede agregar el recinto nuevo abajo."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                    modifier = Modifier.padding(vertical = 8.dp),
                )
            } else {
                Column(
                    Modifier
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xFFF8FAFC)),
                ) {
                    filtrados.forEach { recinto ->
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clickable {
                                    onSeleccionar(recinto.codigo)
                                    abierto = false
                                    consulta = ""
                                }
                                .padding(horizontal = 14.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(
                                    recinto.nombre,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Ink,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    "${recinto.codigo} · circ. ${recinto.circunscripcion ?: "—"}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Muted,
                                )
                            }
                            if (recinto.codigo == codigoSeleccionado) {
                                Icon(
                                    Icons.Filled.CheckCircle,
                                    null,
                                    tint = Green,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EstadoChip(estado: String) {
    val (fondo, color) = when (estado) {
        "registrada" -> GoldSoft to Color(0xFF8A6D0B)
        "en_custodia" -> BlueSoft to Blue
        "en_camino" -> Color(0xFFE0F2FE) to Color(0xFF0369A1)
        "en_recinto" -> AmberSoft to Amber
        "en_retorno" -> AmberSoft to Amber
        "en_cdl" -> GreenSoft to Green
        else -> Color(0xFFF1F5F9) to Muted
    }
    Etiqueta(etiquetaEstado(estado).uppercase(), fondo, color)
}

@Composable
private fun PasoMaleta(numero: String, titulo: String, detalle: String) {
    Row(Modifier.padding(vertical = 7.dp), verticalAlignment = Alignment.Top) {
        Box(
            Modifier
                .size(24.dp)
                .clip(CircleShape)
                .background(Navy),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                numero,
                style = MaterialTheme.typography.labelSmall,
                color = Color.White,
                fontWeight = FontWeight.Bold,
            )
        }
        Spacer(Modifier.width(10.dp))
        Column {
            Text(titulo, style = MaterialTheme.typography.labelLarge, color = Ink)
            Text(detalle, style = MaterialTheme.typography.bodySmall, color = Muted)
        }
    }
}

private fun etiquetaEstado(estado: String): String = when (estado) {
    "registrada" -> "Registrada en CDL"
    "en_custodia" -> "En custodia"
    "en_camino" -> "En camino / bus"
    "en_recinto" -> "En recinto"
    "en_retorno" -> "En retorno"
    "en_cdl" -> "En CDL"
    else -> estado.ifBlank { "—" }
}

private fun etiquetaEvento(tipo: String): String =
    Catalogos.tiposEventoMaleta.firstOrNull { it.first == tipo }?.second
        ?: if (tipo == "registro") "Registrar en el CDL" else tipo

private fun etiquetaTransporte(valor: String): String =
    Catalogos.transportes.firstOrNull { it.first == valor }?.second ?: valor.ifBlank { "—" }

@Suppress("unused")
private fun camposMaleta(json: JSONObject): List<String> =
    json.keys().asSequence().toList()
