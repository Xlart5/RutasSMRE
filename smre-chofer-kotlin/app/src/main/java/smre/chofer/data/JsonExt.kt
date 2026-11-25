package smre.chofer.data

import org.json.JSONObject

/**
 * JSONObject.optString devuelve la cadena "null" cuando el valor es JSON null.
 * En la app eso provocaba que se enviara "null" como código de recinto al
 * servidor. Este helper devuelve "" en ese caso.
 */
fun JSONObject.texto(clave: String): String {
    val valor = opt(clave) ?: return ""
    return if (valor === JSONObject.NULL) "" else valor.toString()
}
