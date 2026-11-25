package smre.cdl.ui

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import smre.cdl.BuildConfig
import smre.cdl.ui.theme.Gold
import smre.cdl.ui.theme.Navy
import smre.cdl.ui.theme.NavyLight

/** Ingreso del operador con la credencial creada por el administrador en la web. */
@Composable
fun AccesoScreen(vm: CdlViewModel) {
    val cargando by vm.cargando.collectAsState()
    val error by vm.error.collectAsState()

    var codigo by remember { mutableStateOf("") }
    var servidor by remember { mutableStateOf(BuildConfig.API_BASE_URL) }
    val scope = rememberCoroutineScope()

    Column(
        Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(Navy, NavyLight)))
            .verticalScroll(rememberScrollState()),
    ) {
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
                        Icons.Filled.QrCodeScanner,
                        null,
                        tint = Navy,
                        modifier = Modifier.size(26.dp),
                    )
                }
                Spacer(Modifier.width(12.dp))
                Text(
                    "SMRE CDL",
                    style = MaterialTheme.typography.labelMedium,
                    color = Gold,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 2.sp,
                )
            }
            Spacer(Modifier.height(26.dp))
            Text(
                "Escaneo del CDL",
                style = MaterialTheme.typography.displaySmall,
                color = Color.White,
            )
            Spacer(Modifier.height(10.dp))
            Text(
                "Ingrese con la credencial que le entregó el administrador. Su celular queda vinculado a una línea de despacho.",
                style = MaterialTheme.typography.bodyMedium,
                color = Color(0xFFC3CFE0),
            )
        }

        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp))
                .background(Color(0xFFF4F6FA))
                .padding(horizontal = 18.dp, vertical = 22.dp),
        ) {
            Campo(
                etiqueta = "Credencial del operador",
                valor = codigo,
                onValor = { codigo = it.trim().uppercase() },
                placeholder = "CDL-XXXXXXXXXX",
            )
            Spacer(Modifier.height(12.dp))
            Campo(
                etiqueta = "Servidor SMRE",
                valor = servidor,
                onValor = { servidor = it },
                placeholder = "https://… o http://IP:3000",
                teclado = KeyboardType.Uri,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                "Use la URL HTTPS de la VPN cuando esté disponible. Para pruebas en la misma Wi-Fi sirve la IP del servidor.",
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFF64748B),
            )
            Spacer(Modifier.height(18.dp))

            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(if (codigo.isBlank() || cargando) Color(0xFFB9C4D6) else Navy)
                    .clip(RoundedCornerShape(16.dp))
                    .clickable(enabled = codigo.isNotBlank() && !cargando) {
                        scope.launch { vm.acceder(codigo, servidor) }
                    }
                    .padding(vertical = 16.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (cargando) "Ingresando…" else "Ingresar",
                    style = MaterialTheme.typography.labelLarge,
                    color = Color.White,
                    fontWeight = FontWeight.SemiBold,
                )
            }

            if (error != null) {
                Spacer(Modifier.height(14.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xFFFDECEC))
                        .padding(14.dp),
                ) {
                    Text(error.orEmpty(), color = Color(0xFFB91C1C), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun Campo(
    etiqueta: String,
    valor: String,
    onValor: (String) -> Unit,
    placeholder: String,
    teclado: KeyboardType = KeyboardType.Text,
) {
    OutlinedTextField(
        value = valor,
        onValueChange = onValor,
        label = { Text(etiqueta) },
        placeholder = { Text(placeholder) },
        singleLine = true,
        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
            keyboardType = teclado,
            imeAction = ImeAction.Next,
        ),
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth(),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = Navy,
            focusedLabelColor = Navy,
            cursorColor = Navy,
        ),
    )
}
