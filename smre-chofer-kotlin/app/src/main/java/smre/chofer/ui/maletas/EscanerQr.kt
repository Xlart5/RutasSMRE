package smre.chofer.ui.maletas

import android.os.Handler
import android.os.Looper
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.FlashOff
import androidx.compose.material.icons.filled.FlashOn
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import smre.chofer.ui.theme.Gold
import smre.chofer.ui.theme.Navy
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Escáner continuo tipo supermercado. Usa CameraX + ML Kit barcode en modo
 * "solo último fotograma": detecta el primer QR o Code 128 y cierra solo.
 * Se mantiene abierto mientras no haya un código válido, sin pedir capturas.
 */
@Composable
fun EscanerQr(
    onCodigo: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val contexto = LocalContext.current
    val ciclo = LocalLifecycleOwner.current
    val codigoActual by rememberUpdatedState(onCodigo)

    val previewView = remember {
        PreviewView(contexto).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        }
    }
    val hiloPrincipal = remember { Handler(Looper.getMainLooper()) }
    val camara = remember { mutableStateOf<Camera?>(null) }
    var linterna by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    DisposableEffect(Unit) {
        val ejecutor = Executors.newSingleThreadExecutor()
        val cerrado = AtomicBoolean(false)
        val futuro = ProcessCameraProvider.getInstance(contexto)
        var proveedor: ProcessCameraProvider? = null
        var escaner: com.google.mlkit.vision.barcode.BarcodeScanner? = null

        futuro.addListener({
            if (cerrado.get()) return@addListener
            try {
                val prov = futuro.get()
                proveedor = prov
                val vistaPrevia = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }
                val lector = BarcodeScanning.getClient(
                    BarcodeScannerOptions.Builder()
                        .setBarcodeFormats(
                            Barcode.FORMAT_QR_CODE,
                            Barcode.FORMAT_DATA_MATRIX,
                            Barcode.FORMAT_AZTEC,
                            Barcode.FORMAT_PDF417,
                            Barcode.FORMAT_CODE_128,
                            Barcode.FORMAT_CODE_39,
                            Barcode.FORMAT_CODE_93,
                            Barcode.FORMAT_CODABAR,
                            Barcode.FORMAT_EAN_13,
                            Barcode.FORMAT_EAN_8,
                            Barcode.FORMAT_UPC_A,
                            Barcode.FORMAT_UPC_E,
                            Barcode.FORMAT_ITF,
                        )
                        .build(),
                )
                escaner = lector

                val analisis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()

                val yaDetectado = AtomicBoolean(false)
                analisis.setAnalyzer(ejecutor) { imagen ->
                    if (yaDetectado.get()) {
                        imagen.close()
                        return@setAnalyzer
                    }
                    val media = imagen.image
                    if (media == null) {
                        imagen.close()
                        return@setAnalyzer
                    }
                    val entrada = InputImage.fromMediaImage(
                        media,
                        imagen.imageInfo.rotationDegrees,
                    )
                    lector.process(entrada)
                        .addOnSuccessListener { codigos ->
                            if (yaDetectado.get()) return@addOnSuccessListener
                            val valor = codigos.firstOrNull { !it.rawValue.isNullOrBlank() }
                                ?.rawValue
                            if (valor != null) {
                                yaDetectado.set(true)
                                hiloPrincipal.post { codigoActual(valor) }
                            }
                        }
                        .addOnCompleteListener { imagen.close() }
                }

                prov.unbindAll()
                camara.value = prov.bindToLifecycle(
                    ciclo,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    vistaPrevia,
                    analisis,
                )
            } catch (e: Exception) {
                error = "No se pudo abrir la cámara: ${e.message ?: "error desconocido"}"
            }
        }, ContextCompat.getMainExecutor(contexto))

        onDispose {
            cerrado.set(true)
            try {
                proveedor?.unbindAll()
            } catch (_: Exception) {
                // La cámara pudo liberarse antes de terminar el enlace.
            }
            try {
                escaner?.close()
            } catch (_: Exception) {
                // Sin efecto: el proceso termina de todos modos.
            }
            ejecutor.shutdown()
        }
    }

    Dialog(
        onDismissRequest = onCerrar,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            AndroidView(
                factory = { previewView },
                modifier = Modifier.fillMaxSize(),
            )

            // Marco guía
            Box(
                Modifier
                    .align(Alignment.Center)
                    .size(260.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .border(3.dp, Gold, RoundedCornerShape(24.dp)),
            )

            Column(
                Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(Color(0xAA000000))
                    .padding(horizontal = 18.dp, vertical = 18.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(Color(0x22FFFFFF)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Filled.QrCodeScanner,
                            null,
                            tint = Gold,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            "Escanear maleta",
                            style = MaterialTheme.typography.titleMedium,
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "Apunte al QR o al código de barras",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFFB9C6DA),
                        )
                    }
                    Box(
                        Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(Color(0x22FFFFFF))
                            .clickable { onCerrar() },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Filled.Close,
                            "Cerrar escáner",
                            tint = Color.White,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                }
            }

            Column(
                Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Color(0xAA000000))
                    .padding(horizontal = 24.dp, vertical = 22.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                error?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color(0xFFFFC9C9),
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(12.dp))
                }
                Text(
                    "El escaneo se detiene solo al leer un código válido.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFFB9C6DA),
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(14.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier
                            .clip(RoundedCornerShape(14.dp))
                            .background(Color(0x33FFFFFF))
                            .clickable { onCerrar() }
                            .padding(horizontal = 18.dp, vertical = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            "Cerrar",
                            style = MaterialTheme.typography.labelLarge,
                            color = Color.White,
                        )
                    }
                    Box(
                        Modifier
                            .clip(RoundedCornerShape(14.dp))
                            .background(if (linterna) Gold else Color(0x33FFFFFF))
                            .clickable {
                                linterna = !linterna
                                camara.value?.cameraControl?.enableTorch(linterna)
                            }
                            .padding(horizontal = 18.dp, vertical = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                if (linterna) Icons.Filled.FlashOn else Icons.Filled.FlashOff,
                                null,
                                tint = if (linterna) Navy else Color.White,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                if (linterna) "Linterna encendida" else "Encender linterna",
                                style = MaterialTheme.typography.labelLarge,
                                color = if (linterna) Navy else Color.White,
                            )
                        }
                    }
                }
            }
        }
    }
}
