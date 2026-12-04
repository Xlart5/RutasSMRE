package smre.chofer.ui.track

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy

/** Pestaña de ruta: únicamente el mapa con la ruta asignada por zona. */
@Composable
fun RutaScreen(vm: AppViewModel) {
    val ruta by vm.rutaZona.collectAsState()
    val cargando by vm.cargandoRutaZona.collectAsState()
    val error by vm.rutaZonaError.collectAsState()
    val maletaUi by vm.maletaUi.collectAsState()

    LaunchedEffect(Unit) {
        vm.cargarRutaZona()
        vm.cargarLugares()
    }

    Box(Modifier.fillMaxSize()) {
        MapaZona(
            ruta = ruta,
            todosLosRecintos = maletaUi.recintos.filter { it.tipo != "cdl" },
            onActualizar = { vm.cargarRutaZona(forzar = true) },
            modifier = Modifier
                .fillMaxSize()
                .padding(12.dp),
        )

        if (ruta == null) {
            Box(
                Modifier
                    .fillMaxSize()
                    .padding(horizontal = 40.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    modifier = Modifier
                        .shadow(16.dp, RoundedCornerShape(24.dp), clip = false)
                        .clip(RoundedCornerShape(24.dp))
                        .background(Color.White)
                        .padding(horizontal = 24.dp, vertical = 26.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (cargando) {
                        CircularProgressIndicator(
                            color = Gold,
                            strokeWidth = 3.dp,
                            modifier = Modifier.size(34.dp),
                        )
                        Spacer(Modifier.height(16.dp))
                        Text(
                            "Calculando tu ruta",
                            style = MaterialTheme.typography.titleMedium,
                            color = Navy,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "Cargando la ruta de su vehículo…",
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                            textAlign = TextAlign.Center,
                        )
                    } else {
                        Box(
                            Modifier
                                .size(52.dp)
                                .clip(CircleShape)
                                .background(Gold.copy(alpha = 0.16f)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                Icons.Outlined.CloudOff,
                                contentDescription = null,
                                tint = Navy,
                                modifier = Modifier.size(26.dp),
                            )
                        }
                        Spacer(Modifier.height(14.dp))
                        Text(
                            "Sin ruta disponible",
                            style = MaterialTheme.typography.titleMedium,
                            color = Navy,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            error ?: "No se pudo cargar la ruta asignada.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.widthIn(max = 240.dp),
                        )
                        Spacer(Modifier.height(18.dp))
                        Button(
                            onClick = { vm.cargarRutaZona() },
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = Navy,
                                contentColor = Color.White,
                            ),
                        ) {
                            Icon(
                                Icons.Filled.Refresh,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(Modifier.size(8.dp))
                            Text("Reintentar", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }
}
