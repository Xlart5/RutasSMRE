package smre.chofer.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Info
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import smre.chofer.ui.theme.Amber
import smre.chofer.ui.theme.AmberSoft
import smre.chofer.ui.theme.Blue
import smre.chofer.ui.theme.BlueSoft
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldSoft
import smre.chofer.ui.theme.Green
import smre.chofer.ui.theme.GreenSoft
import smre.chofer.ui.theme.Ink
import smre.chofer.ui.theme.Ink2
import smre.chofer.ui.theme.LineStrong
import smre.chofer.ui.theme.Line
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import smre.chofer.ui.theme.Red
import smre.chofer.ui.theme.RedSoft
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val zona: ZoneId = ZoneId.of("America/La_Paz")
private val fmtFechaHora = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss", Locale("es", "BO"))
private val fmtHora = DateTimeFormatter.ofPattern("HH:mm:ss", Locale("es", "BO"))
private val fmtFecha = DateTimeFormatter.ofPattern("dd MMM", Locale("es", "BO"))

fun formatearFechaHora(ms: Long): String =
    if (ms <= 0) "—" else Instant.ofEpochMilli(ms).atZone(zona).format(fmtFechaHora)

fun formatearHora(ms: Long): String =
    if (ms <= 0) "—" else Instant.ofEpochMilli(ms).atZone(zona).format(fmtHora)

fun formatearFecha(ms: Long): String =
    if (ms <= 0) "—" else Instant.ofEpochMilli(ms).atZone(zona).format(fmtFecha)

fun formatearCoordenada(valor: Double): String =
    String.format(Locale.US, "%.6f", valor)

fun formatearDuracion(desdeMs: Long?): String {
    if (desdeMs == null) return "00:00:00"
    val total = ((System.currentTimeMillis() - desdeMs) / 1000).coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return String.format(Locale.US, "%02d:%02d:%02d", h, m, s)
}

@Composable
fun Tarjeta(
    modifier: Modifier = Modifier,
    color: Color = MaterialTheme.colorScheme.surface,
    borde: Color = Line,
    contenido: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = color,
        border = androidx.compose.foundation.BorderStroke(1.dp, borde),
    ) {
        Column(Modifier.padding(16.dp), content = contenido)
    }
}

@Composable
fun SeccionTitulo(
    texto: String,
    modifier: Modifier = Modifier,
    accion: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier = modifier.fillMaxWidth().padding(top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            texto,
            style = MaterialTheme.typography.titleMedium,
            color = Ink2,
            modifier = Modifier.weight(1f).semantics { heading() },
        )
        accion?.invoke()
    }
}

@Composable
fun Etiqueta(
    texto: String,
    fondo: Color,
    colorTexto: Color,
    icono: ImageVector? = null,
) {
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(fondo)
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icono != null) {
            Icon(icono, null, tint = colorTexto, modifier = Modifier.size(13.dp))
            Spacer(Modifier.width(5.dp))
        }
        Text(
            texto,
            style = MaterialTheme.typography.labelMedium,
            color = colorTexto,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
fun Punto(color: Color, size: Int = 8) {
    Box(
        Modifier
            .size(size.dp)
            .clip(CircleShape)
            .background(color),
    )
}

@Composable
fun Dato(
    valor: String,
    etiqueta: String,
    color: Color = Ink,
    modifier: Modifier = Modifier,
) {
    Column(modifier) {
        Text(
            valor,
            style = MaterialTheme.typography.headlineSmall,
            color = color,
        )
        Text(
            etiqueta,
            style = MaterialTheme.typography.labelMedium,
            color = Muted,
        )
    }
}

@Composable
fun FilaInfo(
    etiqueta: String,
    valor: String,
    valorColor: Color = Ink,
    valorPeso: FontWeight = FontWeight.Medium,
) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(etiqueta, style = MaterialTheme.typography.bodyMedium, color = Muted, modifier = Modifier.weight(1f))
        Text(
            valor,
            style = MaterialTheme.typography.bodyMedium,
            color = valorColor,
            fontWeight = valorPeso,
            textAlign = TextAlign.End,
        )
    }
}

@Composable
fun CampoTexto(
    valor: String,
    onValorCambio: (String) -> Unit,
    etiqueta: String,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    ayuda: String? = null,
    error: String? = null,
    enabled: Boolean = true,
    numerico: Boolean = false,
    lineas: Int = 1,
    maxCaracteres: Int = 120,
    imeAction: ImeAction = ImeAction.Next,
    sufijo: (@Composable () -> Unit)? = null,
) {
    Column(modifier.fillMaxWidth()) {
        OutlinedTextField(
            value = valor,
            onValueChange = { if (it.length <= maxCaracteres) onValorCambio(it) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text(etiqueta) },
            placeholder = if (placeholder.isNotBlank()) {
                { Text(placeholder, color = Muted) }
            } else {
                null
            },
            enabled = enabled,
            isError = error != null,
            singleLine = lineas == 1,
            minLines = lineas,
            shape = RoundedCornerShape(12.dp),
            keyboardOptions = KeyboardOptions(
                keyboardType = if (numerico) KeyboardType.Number else KeyboardType.Text,
                imeAction = imeAction,
            ),
            trailingIcon = sufijo,
            supportingText = when {
                error != null -> {
                    { Text(error, color = Red) }
                }
                ayuda != null -> {
                    { Text(ayuda, color = Muted) }
                }
                else -> null
            },
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = Navy,
                unfocusedBorderColor = LineStrong,
                focusedLabelColor = Navy,
                cursorColor = Navy,
                focusedContainerColor = Color.White,
                unfocusedContainerColor = Color.White,
                disabledContainerColor = Color(0xFFF7F8FB),
            ),
        )
    }
}

@Composable
fun CampoSeleccion(
    etiqueta: String,
    valor: String,
    opciones: List<String>,
    onSeleccionar: (String) -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    placeholder: String = "Seleccione una opción",
) {
    var abierto by remember { mutableStateOf(false) }
    Column(modifier.fillMaxWidth()) {
        Text(etiqueta, style = MaterialTheme.typography.labelMedium, color = Muted)
        Spacer(Modifier.height(6.dp))
        Box {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (habilitado) Color.White else Color(0xFFF7F8FB))
                    .border(1.dp, if (abierto) Navy else LineStrong, RoundedCornerShape(12.dp))
                    .clickable(enabled = habilitado) { abierto = true }
                    .padding(horizontal = 14.dp, vertical = 14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    valor.ifBlank { placeholder },
                    style = MaterialTheme.typography.bodyLarge,
                    color = if (valor.isBlank()) Muted else Ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Icon(
                    Icons.Filled.ArrowDropDown,
                    null,
                    tint = if (habilitado) Navy else Line,
                )
            }
            DropdownMenu(
                expanded = abierto,
                onDismissRequest = { abierto = false },
                modifier = Modifier.background(Color.White),
            ) {
                opciones.forEach { opcion ->
                    DropdownMenuItem(
                        text = {
                            Text(
                                opcion,
                                style = MaterialTheme.typography.bodyLarge,
                                color = if (opcion == valor) Navy else Ink,
                                fontWeight = if (opcion == valor) FontWeight.SemiBold else FontWeight.Normal,
                            )
                        },
                        onClick = {
                            onSeleccionar(opcion)
                            abierto = false
                        },
                    )
                }
            }
        }
    }
}

@Composable
fun BotonPrincipal(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    cargando: Boolean = false,
    icono: ImageVector? = null,
    color: Color = Navy,
    colorTexto: Color = Color.White,
) {
    Surface(
        onClick = onClick,
        enabled = habilitado && !cargando,
        modifier = modifier.fillMaxWidth().heightIn(min = 52.dp),
        shape = RoundedCornerShape(12.dp),
        color = if (habilitado) color else Color(0xFFE2E8F0),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (cargando) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    color = colorTexto,
                    strokeWidth = 2.dp,
                )
                Spacer(Modifier.width(10.dp))
            } else if (icono != null) {
                Icon(icono, null, tint = colorTexto, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
            }
            Text(
                texto,
                style = MaterialTheme.typography.labelLarge,
                color = if (habilitado) colorTexto else Muted,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
fun BotonSecundario(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    habilitado: Boolean = true,
    icono: ImageVector? = null,
    color: Color = Navy,
) {
    Surface(
        onClick = onClick,
        enabled = habilitado,
        modifier = modifier.heightIn(min = 48.dp),
        shape = RoundedCornerShape(12.dp),
        color = Color.White,
        border = androidx.compose.foundation.BorderStroke(1.dp, LineStrong),
    ) {
        Row(
            Modifier.padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icono != null) {
                Icon(icono, null, tint = color, modifier = Modifier.size(17.dp))
                Spacer(Modifier.width(7.dp))
            }
            Text(texto, style = MaterialTheme.typography.labelLarge, color = color)
        }
    }
}

@Composable
fun Aviso(
    texto: String,
    modifier: Modifier = Modifier,
    tipo: String = "info",
) {
    val (fondo, color, icono) = when (tipo) {
        "ok" -> Triple(GreenSoft, Green, Icons.Filled.CheckCircle)
        "error" -> Triple(RedSoft, Red, Icons.Filled.ErrorOutline)
        "alerta" -> Triple(AmberSoft, Amber, Icons.Filled.Info)
        "azul" -> Triple(BlueSoft, Blue, Icons.Filled.Info)
        else -> Triple(GoldSoft, Color(0xFF8A6D0B), Icons.Filled.Info)
    }
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(fondo)
            .padding(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(icono, null, tint = color, modifier = Modifier.size(17.dp))
        Spacer(Modifier.width(9.dp))
        Text(
            texto,
            style = MaterialTheme.typography.bodyMedium,
            color = color,
        )
    }
}

@Composable
fun Encabezado(
    titulo: String,
    subtitulo: String,
    modifier: Modifier = Modifier,
    contenido: (@Composable RowScope.() -> Unit)? = null,
) {
    Column(
        modifier
            .fillMaxWidth()
            .padding(top = 12.dp, bottom = 8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    titulo,
                    style = MaterialTheme.typography.headlineSmall,
                    color = Ink,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    subtitulo,
                    style = MaterialTheme.typography.bodyMedium,
                    color = Muted,
                )
            }
            contenido?.let {
                Row(verticalAlignment = Alignment.CenterVertically, content = it)
            }
        }
        Spacer(Modifier.height(6.dp))
    }
}

@Composable
fun Medidor(
    fraccion: Float,
    color: Color,
    modifier: Modifier = Modifier,
    altura: Int = 7,
) {
    Box(
        modifier
            .fillMaxWidth()
            .height(altura.dp)
            .clip(CircleShape)
            .background(Color(0xFFEEF1F6)),
    ) {
        Box(
            Modifier
                .fillMaxWidth(fraccion.coerceIn(0f, 1f))
                .height(altura.dp)
                .clip(CircleShape)
                .background(color),
        )
    }
}

/**
 * Fila que lleva a otra pantalla: ícono (o número de paso), título, detalle y
 * flecha. Alto mínimo de 56 dp para tocarla con comodidad en el campo.
 */
@Composable
fun FilaMenu(
    titulo: String,
    detalle: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icono: ImageVector? = null,
    paso: Int? = null,
    colorIcono: Color = Navy,
    fondoIcono: Color = Color(0xFFF1F4F9),
    destacado: Boolean = false,
) {
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth().heightIn(min = 56.dp),
        color = Color.Transparent,
        shape = RoundedCornerShape(12.dp),
    ) {
        Row(
            Modifier.padding(horizontal = 4.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(38.dp)
                    .clip(if (paso != null) CircleShape else RoundedCornerShape(10.dp))
                    .background(if (destacado) Gold else fondoIcono),
                contentAlignment = Alignment.Center,
            ) {
                if (paso != null) {
                    Text(
                        "$paso",
                        style = MaterialTheme.typography.labelLarge,
                        color = Navy,
                        fontWeight = FontWeight.Bold,
                    )
                } else if (icono != null) {
                    Icon(icono, null, tint = colorIcono, modifier = Modifier.size(20.dp))
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(titulo, style = MaterialTheme.typography.titleMedium, color = Ink)
                Text(detalle, style = MaterialTheme.typography.bodySmall, color = Muted)
            }
            Icon(
                Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = null,
                tint = LineStrong,
                modifier = Modifier.size(22.dp),
            )
        }
    }
}

/** Separador fino entre filas de una misma tarjeta. */
@Composable
fun Separador(modifier: Modifier = Modifier) {
    Box(
        modifier
            .fillMaxWidth()
            .padding(start = 54.dp)
            .height(1.dp)
            .background(Line),
    )
}
