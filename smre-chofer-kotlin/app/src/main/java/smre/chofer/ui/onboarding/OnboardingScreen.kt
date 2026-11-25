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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import smre.chofer.data.Catalogos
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

/**
 * Alta del responsable. El identificador único del dispositivo se obtiene del
 * sistema en segundo plano (AppViewModel), no se muestra ni se puede editar:
 * el chofer solo completa sus datos y su territorio.
 */
@Composable
fun OnboardingScreen(vm: AppViewModel) {
    val registroUi by vm.registroUi.collectAsState()

    var paso by remember { mutableStateOf(0) }
    var nombre by remember { mutableStateOf("") }
    var cargo by remember { mutableStateOf("") }
    var carnet by remember { mutableStateOf("") }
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
                "Registro del responsable",
                style = MaterialTheme.typography.displaySmall,
                color = Color.White,
                lineHeight = 38.sp,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                "Registre sus datos y el territorio donde trabaja para comenzar el recorrido.",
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
                    nombre = nombre,
                    onNombre = { nombre = it },
                    cargo = cargo,
                    onCargo = { cargo = it },
                    carnet = carnet,
                    onCarnet = { carnet = it.uppercase() },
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
                    texto = if (paso == 0) "Continuar" else "Registrar dispositivo",
                    cargando = registroUi.guardando,
                    habilitado = !registroUi.guardando,
                    onClick = {
                        errorPaso = null
                        if (paso == 0) {
                            if (nombre.trim().length < 3) {
                                errorPaso = "Escriba el nombre completo del responsable."
                            } else if (cargo.isBlank()) {
                                errorPaso = "Seleccione el cargo que desempeñará."
                            } else if (carnet.trim().length < 4) {
                                errorPaso = "Escriba el carnet de identidad."
                            } else {
                                paso = 1
                            }
                        } else {
                            if (circunscripcion == 0) {
                                errorPaso = "Seleccione la circunscripción."
                            } else if (municipio.isBlank()) {
                                errorPaso = "Seleccione el municipio."
                            } else {
                                vm.registrar(
                                    nombre = nombre,
                                    cargo = cargo,
                                    circunscripcion = circunscripcion,
                                    municipio = municipio,
                                    provincia = provincia,
                                    carnet = carnet,
                                )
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
        listOf("Responsable", "Territorio").forEachIndexed { i, etiqueta ->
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
            if (i < 1) Spacer(Modifier.width(8.dp))
        }
    }
}

@Composable
private fun PasoResponsable(
    nombre: String,
    onNombre: (String) -> Unit,
    cargo: String,
    onCargo: (String) -> Unit,
    carnet: String,
    onCarnet: (String) -> Unit,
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
                Text("Datos del responsable", style = MaterialTheme.typography.titleMedium, color = Ink)
                Text("Aparecerán en el reporte del TED", style = MaterialTheme.typography.bodySmall, color = Muted)
            }
        }

        Spacer(Modifier.height(14.dp))
        CampoTexto(
            valor = nombre,
            onValorCambio = onNombre,
            etiqueta = "Nombre completo",
            placeholder = "Ej. Juan Carlos Mamani Quispe",
            maxCaracteres = 80,
        )
        Spacer(Modifier.height(12.dp))
        CampoSeleccion(
            etiqueta = "Cargo",
            valor = cargo,
            opciones = Catalogos.cargos,
            onSeleccionar = onCargo,
        )
        Spacer(Modifier.height(12.dp))
        CampoTexto(
            valor = carnet,
            onValorCambio = onCarnet,
            etiqueta = "Carnet de identidad",
            placeholder = "Ej. 1234567",
            maxCaracteres = 30,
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

    Spacer(Modifier.height(12.dp))

    Tarjeta(color = Color(0xFFF9FBFE)) {
        Text(
            "El registro queda vinculado a este dispositivo. Si necesita corregir datos, " +
                "comuníquese con el administrador del sistema.",
            style = MaterialTheme.typography.bodySmall,
            color = Muted,
        )
    }
}
