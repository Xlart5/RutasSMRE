package smre.chofer.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.LockPerson
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Route
import androidx.compose.material.icons.filled.SpaceDashboard
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.core.content.ContextCompat
import androidx.compose.ui.unit.dp
import smre.chofer.ui.alertas.AlertasScreen
import smre.chofer.ui.components.BotonPrincipal
import smre.chofer.ui.components.BotonSecundario
import smre.chofer.ui.home.HomeScreen
import smre.chofer.ui.maletas.EscanerQr
import smre.chofer.ui.recinto.VerificarRecintoScreen
import smre.chofer.ui.viaje.MiViajeScreen
import smre.chofer.ui.cronologia.CronologiaScreen
import smre.chofer.ui.maletas.MaletasScreen
import smre.chofer.ui.onboarding.OnboardingScreen
import smre.chofer.ui.perfil.PerfilScreen
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.GoldSoft
import smre.chofer.ui.theme.Line
import smre.chofer.ui.theme.Muted
import smre.chofer.ui.theme.Navy
import smre.chofer.ui.theme.NavyLight
import smre.chofer.ui.theme.NavySoft
import smre.chofer.ui.theme.Red
import smre.chofer.ui.track.RutaScreen
import smre.chofer.ui.track.TrackScreen

private enum class Tab(val titulo: String, val icono: ImageVector) {
    INICIO("Inicio", Icons.Filled.SpaceDashboard),
    RECORRIDO("Recorrido", Icons.Filled.Route),
    MALETAS("Maletas", Icons.Filled.Inventory2),
    ALERTAS("Alertas", Icons.Filled.Notifications),
    RUTA("Ruta", Icons.Filled.Map),
    PERFIL("Perfil", Icons.Filled.Person),
}

/** Alertas se abre con la campanita; no aparece en la navegación inferior. */
private val TABS_NAVEGACION = listOf(
    Tab.INICIO,
    Tab.RECORRIDO,
    Tab.MALETAS,
    Tab.RUTA,
    Tab.PERFIL,
)

@Composable
fun RootScreen(vm: AppViewModel) {
    val registro by vm.registro.collectAsState()
    val cargando by vm.cargando.collectAsState()
    val bloqueo by vm.bloqueo.collectAsState()
    val stats by vm.stats.collectAsState()

    val snackbar = remember { SnackbarHostState() }
    val contexto = LocalContext.current
    var tab by rememberSaveable { mutableStateOf(Tab.INICIO.name) }
    var mostrarEscaner by remember { mutableStateOf(false) }
    var mostrarVerificacion by remember { mutableStateOf(false) }
    var mostrarViaje by remember { mutableStateOf(false) }
    var mostrarCronologia by remember { mutableStateOf(false) }
    val recintoCercano by vm.recintoCercano.collectAsState()

    val permisoCamara = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { concedido -> if (concedido) mostrarEscaner = true }

    fun abrirEscanerDelRecinto() {
        val concedido = ContextCompat.checkSelfPermission(
            contexto,
            Manifest.permission.CAMERA,
        ) == PackageManager.PERMISSION_GRANTED
        if (concedido) mostrarEscaner = true
        else permisoCamara.launch(Manifest.permission.CAMERA)
    }

    LaunchedEffect(vm) {
        vm.iniciar()
        vm.mensajes.collect { mensaje -> snackbar.showSnackbar(mensaje) }
    }

    val permisos = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { }

    LaunchedEffect(registro) {
        if (registro != null) {
            val lista = buildList {
                add(Manifest.permission.ACCESS_FINE_LOCATION)
                add(Manifest.permission.ACCESS_COARSE_LOCATION)
                if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
            }
            permisos.launch(lista.toTypedArray())
        }
    }

    when {
        cargando -> PantallaCargando()
        bloqueo != null -> PantallaBloqueo(
            mensaje = bloqueo!!,
            onReintentar = { vm.reintentarArranque() },
        )
        registro == null -> OnboardingScreen(vm)
        else -> {
            val seleccionada = Tab.entries.firstOrNull { it.name == tab } ?: Tab.INICIO
            Scaffold(
                containerColor = Color(0xFFF4F6FA),
                snackbarHost = { SnackbarHost(snackbar) },
                bottomBar = {
                    BarraNavegacion(
                        seleccionada = seleccionada,
                        onSeleccionar = { tab = it.name },
                    )
                },
            ) { padding ->
                Box(Modifier.fillMaxSize().padding(padding)) {
                    when (seleccionada) {
                        Tab.INICIO -> HomeScreen(
                            vm = vm,
                            onIrARecorrido = { tab = Tab.RECORRIDO.name },
                            onIrAMaletas = { tab = Tab.MALETAS.name },
                            onIrAAlertas = { tab = Tab.ALERTAS.name },
                            onVerificarRecinto = { mostrarVerificacion = true },
                            onMiViaje = { mostrarViaje = true },
                            onCronologia = { mostrarCronologia = true },
                        )
                        Tab.RECORRIDO -> TrackScreen(vm)
                        Tab.MALETAS -> MaletasScreen(vm)
                        Tab.ALERTAS -> AlertasScreen(vm)
                        Tab.RUTA -> RutaScreen(vm)
                        Tab.PERFIL -> PerfilScreen(vm)
                    }
                }
            }

            // Aviso automático al entrar a la geocerca del recinto (300 m).
            recintoCercano?.let { lugar ->
                AlertDialog(
                    onDismissRequest = { vm.descartarAvisoRecinto() },
                    containerColor = Color.White,
                    shape = RoundedCornerShape(22.dp),
                    title = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                Modifier
                                    .size(38.dp)
                                    .clip(CircleShape)
                                    .background(GoldSoft),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    Icons.Filled.Map,
                                    contentDescription = null,
                                    tint = Navy,
                                    modifier = Modifier.size(21.dp),
                                )
                            }
                            Spacer(Modifier.width(10.dp))
                            Text(
                                "Dentro de la geocerca",
                                style = MaterialTheme.typography.titleMedium,
                                color = Navy,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    },
                    text = {
                        Text(
                            "Estás dentro de la geocerca del recinto electoral “${lugar.nombre}”. " +
                                "La maleta que escanee se asignará automáticamente a este recinto.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = Muted,
                        )
                    },
                    confirmButton = {
                        TextButton(onClick = {
                            vm.seleccionarRecinto(lugar.codigo)
                            vm.descartarAvisoRecinto()
                            abrirEscanerDelRecinto()
                        }) {
                            Text(
                                "Escanear maleta electoral",
                                color = Navy,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                    },
                    dismissButton = {
                        TextButton(onClick = { vm.descartarAvisoRecinto() }) {
                            Text("Ahora no", color = Muted)
                        }
                    },
                )
            }

            if (mostrarViaje) {
                MiViajeScreen(vm = vm, onCerrar = { mostrarViaje = false })
            }

            if (mostrarCronologia) {
                val lugares = vm.maletaUi.collectAsState().value.let { it.cdls + it.recintos }
                CronologiaScreen(lugaresConocidos = lugares, onCerrar = { mostrarCronologia = false })
            }

            if (mostrarVerificacion) {
                VerificarRecintoScreen(vm = vm, onCerrar = { mostrarVerificacion = false })
            }

            if (mostrarEscaner) {
                EscanerQr(
                    onCodigo = { valor ->
                        mostrarEscaner = false
                        vm.procesarEscaneo(valor)
                    },
                    onCerrar = { mostrarEscaner = false },
                )
            }
        }
    }
}

@Composable
private fun BarraNavegacion(
    seleccionada: Tab,
    onSeleccionar: (Tab) -> Unit,
) {
    Surface(color = Color.White, shadowElevation = 12.dp) {
        Row(
            Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(vertical = 8.dp, horizontal = 8.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
        ) {
            TABS_NAVEGACION.forEach { item ->
                val activo = item == seleccionada
                Column(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .clickable { onSeleccionar(item) }
                        .padding(vertical = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Icon(
                        item.icono,
                        contentDescription = item.titulo,
                        tint = if (activo) Navy else Muted,
                        modifier = Modifier.size(22.dp),
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        item.titulo,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (activo) Navy else Muted,
                        fontWeight = if (activo) FontWeight.Bold else FontWeight.Normal,
                    )
                    Spacer(Modifier.height(3.dp))
                    Box(
                        Modifier
                            .width(if (activo) 18.dp else 0.dp)
                            .height(3.dp)
                            .clip(CircleShape)
                            .background(Gold),
                    )
                }
            }
        }
    }
}

@Composable
private fun PantallaCargando() {
    Column(
        Modifier
            .fillMaxSize()
            .background(Navy),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            Modifier
                .size(64.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(Gold),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                Icons.Filled.Route,
                null,
                tint = Navy,
                modifier = Modifier.size(32.dp),
            )
        }
        Spacer(Modifier.height(18.dp))
        Text(
            "SMRE",
            style = MaterialTheme.typography.headlineSmall,
            color = Color.White,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            "Verificando el registro del dispositivo…",
            style = MaterialTheme.typography.bodySmall,
            color = Color(0xFFB9C6DA),
        )
        Spacer(Modifier.height(22.dp))
        CircularProgressIndicator(color = Gold, strokeWidth = 2.dp)
    }
}

@Composable
private fun PantallaBloqueo(mensaje: String, onReintentar: () -> Unit) {
    Column(
        Modifier
            .fillMaxSize()
            .background(Color(0xFFF4F6FA))
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            Modifier
                .size(56.dp)
                .clip(CircleShape)
                .background(Color(0xFFFDECEC)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Filled.LockPerson, null, tint = Red, modifier = Modifier.size(26.dp))
        }
        Spacer(Modifier.height(18.dp))
        Text(
            "Dispositivo bloqueado",
            style = MaterialTheme.typography.headlineSmall,
            color = Navy,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            mensaje,
            style = MaterialTheme.typography.bodyMedium,
            color = Muted,
        )
        Spacer(Modifier.height(22.dp))
        BotonPrincipal(
            texto = "Reintentar",
            onClick = onReintentar,
            color = Navy,
            colorTexto = Color.White,
        )
        Spacer(Modifier.height(10.dp))
        BotonSecundario(
            texto = "Volver al registro",
            onClick = onReintentar,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
