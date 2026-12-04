package smre.cdl.data.prefs

import android.content.Context
import org.json.JSONObject

/** Datos de la sesión del operador de CDL guardados en el teléfono. */
data class SesionCdl(
    val token: String,
    val nombre: String,
    val carnet: String,
    val linea: Int,
    val circunscripcion: Int,
    val cdlId: Int,
)

class SesionStore(private val context: Context) {

    private val prefs = context.getSharedPreferences("smre_cdl", Context.MODE_PRIVATE)

    var servidor: String
        // Los túneles temporales (*.trycloudflare.com) cambian de nombre al
        // reiniciarse y dejan la app sin conexión: se ignoran y se usa el
        // servidor fijo de la compilación.
        get() = prefs.getString("servidor", "").orEmpty()
            .takeUnless { it.contains("trycloudflare.com", ignoreCase = true) }
            .orEmpty()
        set(value) = prefs.edit().putString("servidor", value.trim()).apply()

    fun guardar(token: String, operador: JSONObject): SesionCdl {
        val sesion = SesionCdl(
            token = token,
            nombre = operador.optString("nombre"),
            carnet = operador.optString("carnet"),
            linea = operador.optInt("linea"),
            circunscripcion = operador.optInt("circunscripcion"),
            cdlId = operador.optInt("cdlId"),
        )
        prefs.edit()
            .putString("token", token)
            .putString("operador", operador.toString())
            .apply()
        return sesion
    }

    fun actual(): SesionCdl? {
        val token = prefs.getString("token", null)?.takeIf { it.isNotBlank() }
            ?: return null
        val j = JSONObject(prefs.getString("operador", "{}") ?: "{}")
        return SesionCdl(
            token = token,
            nombre = j.optString("nombre"),
            carnet = j.optString("carnet"),
            linea = j.optInt("linea"),
            circunscripcion = j.optInt("circunscripcion"),
            cdlId = j.optInt("cdlId"),
        )
    }

    fun cerrar() = prefs.edit().remove("token").remove("operador").apply()
}
