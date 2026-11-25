package smre.cdl.security

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import java.security.MessageDigest
import java.util.UUID

/**
 * Identidad del dispositivo.
 *
 * Android 10 (API 29) bloquea la lectura del IMEI para aplicaciones normales.
 * La app intenta leerlo en Android 8/9 con permiso; en Android 10+ muestra el
 * ID seguro del dispositivo y permite escribir el IMEI a mano (marcar *#06#).
 * En ambos casos se calcula una huella (fingerprint) estable para impedir que
 * el registro se copie a otro teléfono.
 */
object DeviceIdentity {

    data class Info(
        val id: String,
        val fuente: String,
        val puedeLeerImei: Boolean,
        val fingerprint: String,
    )

    fun leer(context: Context): Info {
        // Android ID: 64 bits aleatorios por dispositivo, usuario y clave de
        // firma. Es el identificador estable que Android 10+ sí permite leer.
        val androidId = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ANDROID_ID,
        )?.takeIf { it.isNotBlank() && it != "unknown" }

        // Último recurso en dispositivos raros donde ANDROID_ID es nulo: un
        // UUID generado una vez y guardado en el almacenamiento privado.
        val idInstalacion = context
            .getSharedPreferences("smre_device", Context.MODE_PRIVATE)
            .let { prefs ->
                prefs.getString("install_id", null) ?: java.util.UUID.randomUUID()
                    .toString().also { prefs.edit().putString("install_id", it).apply() }
            }

        val serial = leerSerie(context)
        val imei = leerImei(context)
        val idUnico = imei ?: androidId ?: idInstalacion

        // Huella estable aunque se reinstale la app: usa solo identificadores
        // del teléfono (Android ID, serie e IMEI), nunca un UUID de instalación
        // que cambiaría al borrar los datos y dejaría el celular desvinculado.
        val base = "smre:cdl:fp:$androidId|$serial|${imei.orEmpty()}"
        val fingerprint = sha256(
            if (androidId != null) base else "$base|$idInstalacion",
        )

        return when {
            imei != null -> Info(imei, "IMEI", true, fingerprint)
            androidId != null -> Info(androidId, "ID único del dispositivo", false, fingerprint)
            else -> Info(idInstalacion, "ID de instalación", false, fingerprint)
        }
    }

    private fun leerSerie(context: Context): String = try {
        @Suppress("MissingPermission")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Build.getSerial()
        } else {
            @Suppress("DEPRECATION")
            Build.SERIAL
        } ?: ""
    } catch (_: Exception) {
        ""
    }.takeIf { it.isNotBlank() && it != "unknown" } ?: ""

    private fun leerImei(context: Context): String? {
        if (Build.VERSION.SDK_INT > 28) return null
        val permiso = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_PHONE_STATE,
        ) == PackageManager.PERMISSION_GRANTED
        if (!permiso) return null
        return try {
            val tm = context.getSystemService(TelephonyManager::class.java)
            tm?.imei?.takeIf { it.isNotBlank() }
        } catch (_: SecurityException) {
            null
        } catch (_: Exception) {
            null
        }
    }

    /** UUID determinista (v3) a partir del IMEI: el backend nunca guarda el IMEI en claro. */
    fun choferId(imei: String): String =
        UUID.nameUUIDFromBytes("smre:chofer:$imei".toByteArray(Charsets.UTF_8)).toString()

    /** UUID determinista para agrupar los recorridos por circunscripción y municipio. */
    fun rutaId(circunscripcion: Int, municipio: String): String =
        UUID.nameUUIDFromBytes(
            "smre:ruta:$circunscripcion:${municipio.trim().lowercase()}".toByteArray(Charsets.UTF_8),
        ).toString()

    fun hashDispositivo(imei: String): String = sha256("smre:device:$imei")

    fun imeiValido(valor: String): Boolean {
        if (!valor.matches(Regex("\\d{15}"))) return false
        var suma = 0
        for (i in 0 until 15) {
            val digito = valor[14 - i].digitToInt()
            suma += if (i % 2 == 1) {
                val doble = digito * 2
                if (doble > 9) doble - 9 else doble
            } else {
                digito
            }
        }
        return suma % 10 == 0
    }

    fun identificadorValido(valor: String): Boolean {
        val v = valor.trim()
        if (v.isEmpty()) return false
        return if (v.all { it.isDigit() }) imeiValido(v) else v.length >= 8
    }

    private fun sha256(texto: String): String {
        val bytes = MessageDigest.getInstance("SHA-256")
            .digest(texto.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }
}
