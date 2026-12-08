package smre.chofer.ui.onboarding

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.Manifest
import android.util.Patterns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch
import smre.chofer.location.LocationUtils
import smre.chofer.data.geo.CochabambaGeo
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.components.Aviso
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.components.CampoSeleccion
import smre.chofer.ui.components.CampoTexto
import smre.chofer.ui.components.Tarjeta
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldSoft
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Line
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import smre.chofer.ui.theme.NavyLight

/** Límites aproximados del departamento (iguales a los que valida la API). */
private fun dentroDeCochabamba(lat: Double, lon: Double) =
    lat in -18.6..-16.0 && lon in -67.6..-63.9

private val TELEFONO = Regex("^[0-9+\\-\\s]{6,20}$")

/**
 * Alta del notario electoral. El identificador único del dispositivo se obtiene
 * del sistema en segundo plano (AppViewModel), no se muestra ni se puede
 * editar: el notario completa sus datos, su territorio y su domicilio.
 */
@Composable
fun OnboardingScreen(vm: AppViewModel) {
    val registroUi by vm.registroUi.collectAsState()

    var paso by remember { mutableStateOf(0) }
    var nombres by remember { mutableStateOf("") }
    var apellidos by remember { mutableStateOf("") }
    var carnet by remember { mutableStateOf("") }
    var codigoActivacion by remember { mutableStateOf("") }
    var telefono by remember { mutableStateOf("") }
    var correo by remember { mutableStateOf("") }
    var direccion by remember { mutableStateOf("") }
    var domLat by remember { mutableStateOf<Double?>(null) }
    var domLon by remember { mutableStateOf<Double?>(null) }
    var circunscripcion by remember { mutableStateOf(0) }
    var municipio by remember { mutableStateOf("") }
    var errorPaso by remember { mutableStateOf<String?>(null) }

    val provincia = remember(municipio) { CochabambaGeo.provinciaDe(municipio).orEmpty() }
    val municipios = remember(circunscripcion) {
        if (circunscripcion == 0) emptyList() else CochabambaGeo.municipiosDe(circunscripcion).map { it.nombre }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Navy, NavyLight)))
            .verticalScroll(rememberScrollState()),
    ) {
        // --------------------------------------------------------- encabezado
        Column(Modifier.padding(horizontal = 22.dp, vertical = 26.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(46.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Gold),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.VerifiedUser,
                        null,
                        tint = Navy,
                        modifier = Modifier.size(26.dp),
                    )
                }
                Spacer(Modifier.width(12.dp))
                Column {
                    Text(
                        "SMRE",
                        style = MaterialTheme.typography.labelMedium,
                        color = Gold,
                        letterSpacing = 2.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
            Spacer(Modifier.height(26.dp))
            Text(
                "Registro del notario electoral",
                style = MaterialTheme.typography.displaySmall,
                color = Color.White,
                lineHeight = 38.sp,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                "Registre sus datos y la ubicación de su domicilio: con ella se le asignan maletas de recintos cercanos.",
                style = MaterialTheme.typography.bodyMedium,
                color = Color(0xFFC3CFE0),
            )
        }

        // ------------------------------------------------------------- pasos
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp))
                .background(Color(0xFFF4F6FA))
                .padding(horizontal = 18.dp, vertical = 20.dp),
        ) {
            PasoIndicador(paso)

            Spacer(Modifier.height(16.dp))

            if (paso == 0) {
                PasoResponsable(
                    nombres = nombres,
                    onNombres = { nombres = it },
                    apellidos = apellidos,
                    onApellidos = { apellidos = it },
                    carnet = carnet,
                    onCarnet = { carnet = it.uppercase().filter { c -> !c.isWhitespace() } },
                    codigoActivacion = codigoActivacion,
                    onCodigoActivacion = { codigoActivacion = it.uppercase().filter { c -> c.isLetterOrDigit() || c == '-' } },
                    telefono = telefono,
                    onTelefono = { telefono = it },
                    correo = correo,
                    onCorreo = { correo = it.trim() },
                    error = errorPaso,
                )
            } else if (paso == 2) {
                PasoDomicilio(
                    direccion = direccion,
                    onDireccion = { direccion = it },
                    lat = domLat,
                    lon = domLon,
                    onUbicacion = { la, lo ->
                        domLat = la
                        domLon = lo
                    },
                    error = errorPaso,
                )
            } else {
                PasoTerritorio(
                    circunscripcion = circunscripcion,
                    onCircunscripcion = {
                        circunscripcion = it
                        municipio = ""
                    },
                    municipio = municipio,
                    onMunicipio = { municipio = it },
                    provincia = provincia,
                    municipios = municipios,
                    error = errorPaso,
                )
            }

            Spacer(Modifier.height(18.dp))

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (paso > 0) {
                    BotonSecundario(
                        texto = "Atrás",
                        onClick = {
                            errorPaso = null
                            paso--
                        },
                        modifier = Modifier.width(110.dp),
                    )
                }
                BotonPrincipal(
                    texto = if (paso < 2) "Continuar" else "Registrar dispositivo",
                    cargando = registroUi.guardando,
                    habilitado = !registroUi.guardando,
                    onClick = {
                        errorPaso = null
                        when (paso) {
                            0 -> errorPaso = when {
                                nombres.trim().length < 2 -> "Escriba sus nombres."
                                apellidos.trim().length < 2 -> "Escriba sus apellidos."
                                carnet.trim().length < 4 -> "Escriba el carnet de identidad."
                                codigoActivacion.count { it.isLetterOrDigit() } != 8 ->
                                    "Escriba el código de activación de 8 caracteres que le entregó el TED."
                                telefono.isNotBlank() && !TELEFONO.matches(telefono.trim()) ->
                                    "El teléfono solo puede tener números (6 a 20)."
                                correo.isNotBlank() && !Patterns.EMAIL_ADDRESS.matcher(correo).matches() ->
                                    "El correo no es válido."
                                else -> null.also { paso = 1 }
                            }
                            1 -> errorPaso = when {
                                circunscripcion == 0 -> "Seleccione la circunscripción."
                                municipio.isBlank() -> "Seleccione el municipio."
                                else -> null.also { paso = 2 }
                            }
                            else -> {
                                val la = domLat
                                val lo = domLon
                                if (la == null || lo == null) {
                                    errorPaso = "Marque su domicilio en el mapa o use su ubicación actual."
                                } else if (!dentroDeCochabamba(la, lo)) {
                                    errorPaso = "El domicilio debe estar dentro del departamento de Cochabamba."
                                } else {
                                    vm.registrar(
                                        nombres = nombres,
                                        apellidos = apellidos,
                                        circunscripcion = circunscripcion,
                                        municipio = municipio,
                                        provincia = provincia,
                                        carnet = carnet,
                                        telefono = telefono,
                                        correo = correo,
                                        domicilioDireccion = direccion,
                                        domicilioLat = la,
                                        domicilioLon = lo,
                                        codigoActivacion = codigoActivacion,
                                    )
                                }
                            }
                        }
                    },
                    modifier = Modifier.weight(1f),
                )
            }

            registroUi.error?.let {
                Spacer(Modifier.height(12.dp))
                Aviso(it, tipo = "error")
            }

            Spacer(Modifier.height(18.dp))
        }
    }
}

@Composable
private fun PasoIndicador(paso: Int) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        listOf("Datos", "Territorio", "Domicilio").forEachIndexed { i, etiqueta ->
            Column(Modifier.weight(1f)) {
                Box(
                    Modifier
                        .height(4.dp)
                        .fillMaxWidth()
                        .clip(CircleShape)
                        .background(if (i <= paso) Gold else Line),
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    "0${i + 1} · $etiqueta",
                    style = MaterialTheme.typography.labelSmall,
                    color = if (i <= paso) Navy else Muted,
                    fontWeight = if (i == paso) FontWeight.Bold else FontWeight.Normal,
                )
            }
            if (i < 2) Spacer(Modifier.width(8.dp))
        }
    }
}

@Composable
private fun PasoResponsable(
    nombres: String,
    onNombres: (String) -> Unit,
    apellidos: String,
    onApellidos: (String) -> Unit,
    carnet: String,
    onCarnet: (String) -> Unit,
    codigoActivacion: String,
    onCodigoActivacion: (String) -> Unit,
    telefono: String,
    onTelefono: (String) -> Unit,
    correo: String,
    onCorreo: (String) -> Unit,
    error: String?,
) {
    Tarjeta {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(38.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(GoldSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.Badge, null, tint = Navy, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column {
                Text("Datos del notario", style = MaterialTheme.typography.titleMedium, color = Ink)
                Text("Aparecerán en el reporte del TED", style = MaterialTheme.typography.bodySmall, color = Muted)
            }
        }

        Spacer(Modifier.height(14.dp))
        CampoTexto(
            valor = nombres,
            onValorCambio = onNombres,
            etiqueta = "Nombres",
            placeholder = "Ej. Juan Carlos",
            maxCaracteres = 80,
        )
        Spacer(Modifier.height(12.dp))
        CampoTexto(
            valor = apellidos,
            onValorCambio = onApellidos,
            etiqueta = "Apellidos",
            placeholder = "Ej. Mamani Quispe",
            maxCaracteres = 80,
        )
        Spacer(Modifier.height(12.dp))
        CampoTexto(
            valor = carnet,
            onValorCambio = onCarnet,
            etiqueta = "Carnet de identidad",
            placeholder = "Ej. 1234567",
            maxCaracteres = 20,
        )
        Spacer(Modifier.height(12.dp))
        CampoTexto(
            valor = codigoActivacion,
            onValorCambio = onCodigoActivacion,
            etiqueta = "Código de activación (se lo entrega el TED)",
            placeholder = "Ej. K7M2-PX9Q",
            maxCaracteres = 9,
        )
        Spacer(Modifier.height(12.dp))
        CampoTexto(
            valor = telefono,
            onValorCambio = onTelefono,
            etiqueta = "Teléfono / celular",
            placeholder = "Ej. 70712345",
            numerico = true,
            maxCaracteres = 20,
        )
        Spacer(Modifier.height(12.dp))
        CampoTexto(
            valor = correo,
            onValorCambio = onCorreo,
            etiqueta = "Correo (opcional)",
            placeholder = "nombre@correo.com",
            maxCaracteres = 120,
            imeAction = androidx.compose.ui.text.input.ImeAction.Done,
        )
        if (error != null) {
            Spacer(Modifier.height(10.dp))
            Aviso(error, tipo = "error")
        }
    }
}

@Composable
private fun PasoTerritorio(
    circunscripcion: Int,
    onCircunscripcion: (Int) -> Unit,
    municipio: String,
    onMunicipio: (String) -> Unit,
    provincia: String,
    municipios: List<String>,
    error: String?,
) {
    Tarjeta {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(38.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(GoldSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.Place, null, tint = Navy, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column {
                Text("Territorio electoral", style = MaterialTheme.typography.titleMedium, color = Ink)
                Text("Datos oficiales del OEP Cochabamba", style = MaterialTheme.typography.bodySmall, color = Muted)
            }
        }

        Spacer(Modifier.height(14.dp))
        CampoSeleccion(
            etiqueta = "Circunscripción uninominal",
            valor = if (circunscripcion == 0) "" else "Circunscripción $circunscripcion",
            opciones = CochabambaGeo.circunscripciones.map { "Circunscripción ${it.numero}" },
            onSeleccionar = { texto ->
                texto.filter { it.isDigit() }.toIntOrNull()?.let(onCircunscripcion)
            },
            placeholder = "Seleccione 20 a 28",
        )

        Spacer(Modifier.height(12.dp))
        CampoSeleccion(
            etiqueta = "Municipio",
            valor = municipio,
            opciones = municipios,
            onSeleccionar = onMunicipio,
            habilitado = municipios.isNotEmpty(),
            placeholder = if (municipios.isEmpty()) {
                "Primero seleccione la circunscripción"
            } else {
                "Seleccione el municipio"
            },
        )

        Spacer(Modifier.height(12.dp))
        CampoTexto(
            valor = provincia,
            onValorCambio = {},
            etiqueta = "Provincia",
            enabled = false,
            placeholder = "Se asigna automáticamente",
            ayuda = "La provincia se completa según el municipio elegido.",
            imeAction = androidx.compose.ui.text.input.ImeAction.Done,
        )

        Spacer(Modifier.height(14.dp))
        if (municipios.isNotEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.LocationOn, null, tint = Navy, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    "${municipios.size} municipio${if (municipios.size == 1) "" else "s"} disponible" +
                        "${if (municipios.size == 1) "" else "s"} en esta circunscripción",
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                )
            }
        }

        if (error != null) {
            Spacer(Modifier.height(10.dp))
            Aviso(error, tipo = "error")
        }
    }

}

@Composable
private fun PasoDomicilio(
    direccion: String,
    onDireccion: (String) -> Unit,
    lat: Double?,
    lon: Double?,
    onUbicacion: (Double, Double) -> Unit,
    error: String?,
) {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    var buscando by remember { mutableStateOf(false) }
    var avisoGps by remember { mutableStateOf<String?>(null) }

    fun leerUbicacion() {
        buscando = true
        avisoGps = null
        alcance.launch {
            val loc = LocationUtils.actual(contexto)
            buscando = false
            if (loc == null) {
                avisoGps = "No se pudo leer el GPS. Active la ubicación o marque el punto en el mapa."
            } else {
                onUbicacion(loc.latitude, loc.longitude)
            }
        }
    }

    val permiso = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { concedidos ->
        if (concedidos.values.any { it }) leerUbicacion()
        else avisoGps = "Sin permiso de ubicación: marque su domicilio tocando el mapa."
    }

    Tarjeta {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(38.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(GoldSoft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.Home, null, tint = Navy, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(10.dp))
            Column {
                Text("Domicilio", style = MaterialTheme.typography.titleMedium, color = Ink)
                Text(
                    "Toque el mapa para marcar dónde vive",
                    style = MaterialTheme.typography.bodySmall,
                    color = Muted,
                )
            }
        }

        Spacer(Modifier.height(14.dp))
        CampoTexto(
            valor = direccion,
            onValorCambio = onDireccion,
            etiqueta = "Dirección o referencia",
            placeholder = "Ej. Av. Blanco Galindo km 5, casa 12",
            maxCaracteres = 200,
            imeAction = androidx.compose.ui.text.input.ImeAction.Done,
        )

        Spacer(Modifier.height(12.dp))
        MapaDomicilio(
            lat = lat,
            lon = lon,
            onElegir = onUbicacion,
            modifier = Modifier
                .fillMaxWidth()
                .height(260.dp),
        )

        Spacer(Modifier.height(10.dp))
        BotonSecundario(
            texto = if (buscando) "Buscando GPS…" else "Usar mi ubicación actual",
            icono = Icons.Filled.MyLocation,
            habilitado = !buscando,
            onClick = {
                permiso.launch(
                    arrayOf(
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION,
                    ),
                )
            },
            modifier = Modifier.fillMaxWidth(),
        )

        if (lat != null && lon != null) {
            Spacer(Modifier.height(8.dp))
            Text(
                "Ubicación marcada: %.5f, %.5f".format(lat, lon),
                style = MaterialTheme.typography.bodySmall,
                color = Muted,
            )
        }
        avisoGps?.let {
            Spacer(Modifier.height(10.dp))
            Aviso(it, tipo = "alerta")
        }
        if (error != null) {
            Spacer(Modifier.height(10.dp))
            Aviso(error, tipo = "error")
        }
    }

    Spacer(Modifier.height(12.dp))

    Tarjeta(color = Color(0xFFF9FBFE)) {
        Text(
            "El registro queda vinculado a este dispositivo y a su CI. Si necesita corregir datos, " +
                "comuníquese con el administrador del sistema.",
            style = MaterialTheme.typography.bodySmall,
            color = Muted,
        )
    }
}
