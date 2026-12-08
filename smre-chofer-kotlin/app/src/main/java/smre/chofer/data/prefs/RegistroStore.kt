package smre.chofer.data.prefs

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.doublePreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import smre.chofer.BuildConfig
import smre.chofer.data.Registro

private val Context.smreDataStore by preferencesDataStore(name = "smre_registro")

/**
 * Almacenamiento del registro único del dispositivo y del token de acceso.
 * El registro se guarda una sola vez; el IMEI es el código único del responsable.
 */
class RegistroStore(private val context: Context) {

    private object K {
        val imei = stringPreferencesKey("imei")
        val imeiFuente = stringPreferencesKey("imei_fuente")
        val nombre = stringPreferencesKey("nombre")
        val cargo = stringPreferencesKey("cargo")
        val circunscripcion = intPreferencesKey("circunscripcion")
        val municipio = stringPreferencesKey("municipio")
        val provincia = stringPreferencesKey("provincia")
        val carnet = stringPreferencesKey("carnet")
        val choferId = stringPreferencesKey("chofer_id")
        val fingerprint = stringPreferencesKey("fingerprint")
        val creadoEn = longPreferencesKey("creado_en")
        val servidorOk = booleanPreferencesKey("servidor_ok")
        val token = stringPreferencesKey("token")
        val tokenExpira = longPreferencesKey("token_expira")
        val servidor = stringPreferencesKey("servidor")
        val registroPendiente = booleanPreferencesKey("registro_pendiente")
        val nombres = stringPreferencesKey("nombres")
        val apellidos = stringPreferencesKey("apellidos")
        val telefono = stringPreferencesKey("telefono")
        val correo = stringPreferencesKey("correo")
        val domicilioDireccion = stringPreferencesKey("domicilio_direccion")
        val domicilioLat = doublePreferencesKey("domicilio_lat")
        val domicilioLon = doublePreferencesKey("domicilio_lon")
        val codigoActivacion = stringPreferencesKey("codigo_activacion")
    }

    val registro: Flow<Registro?> = context.smreDataStore.data.map { p ->
        val imei = p[K.imei] ?: return@map null
        Registro(
            imei = imei,
            imeiFuente = p[K.imeiFuente] ?: "ID de dispositivo",
            nombre = p[K.nombre] ?: "",
            cargo = p[K.cargo] ?: "",
            circunscripcion = p[K.circunscripcion] ?: 0,
            municipio = p[K.municipio] ?: "",
            provincia = p[K.provincia] ?: "",
            carnet = p[K.carnet] ?: "",
            choferId = p[K.choferId] ?: "",
            fingerprint = p[K.fingerprint] ?: "",
            creadoEn = p[K.creadoEn] ?: 0L,
            servidorOk = p[K.servidorOk] ?: false,
            nombres = p[K.nombres] ?: "",
            apellidos = p[K.apellidos] ?: "",
            telefono = p[K.telefono] ?: "",
            correo = p[K.correo] ?: "",
            domicilioDireccion = p[K.domicilioDireccion] ?: "",
            domicilioLat = p[K.domicilioLat],
            domicilioLon = p[K.domicilioLon],
            codigoActivacion = p[K.codigoActivacion] ?: "",
        )
    }

    val servidor: Flow<String> = context.smreDataStore.data.map { p ->
        p[K.servidor] ?: BuildConfig.API_BASE_URL
    }

    val registroPendiente: Flow<Boolean> = context.smreDataStore.data.map { p ->
        p[K.registroPendiente] ?: false
    }

    suspend fun registroActual(): Registro? = registro.first()

    suspend fun guardarRegistro(registro: Registro, servidorOk: Boolean = false) {
        context.smreDataStore.edit { p ->
            p[K.imei] = registro.imei
            p[K.imeiFuente] = registro.imeiFuente
            p[K.nombre] = registro.nombre
            p[K.cargo] = registro.cargo
            p[K.circunscripcion] = registro.circunscripcion
            p[K.municipio] = registro.municipio
            p[K.provincia] = registro.provincia
            p[K.carnet] = registro.carnet
            p[K.choferId] = registro.choferId
            p[K.fingerprint] = registro.fingerprint
            p[K.creadoEn] = registro.creadoEn
            p[K.servidorOk] = servidorOk
            p[K.registroPendiente] = !servidorOk
            p[K.nombres] = registro.nombres
            p[K.apellidos] = registro.apellidos
            p[K.telefono] = registro.telefono
            p[K.correo] = registro.correo
            p[K.domicilioDireccion] = registro.domicilioDireccion
            // Ya usado en el servidor no sirve de nada: solo se guarda mientras
            // el alta esté pendiente (registro sin señal).
            if (servidorOk) p.remove(K.codigoActivacion) else p[K.codigoActivacion] = registro.codigoActivacion
            val lat = registro.domicilioLat
            val lon = registro.domicilioLon
            if (lat != null && lon != null) {
                p[K.domicilioLat] = lat
                p[K.domicilioLon] = lon
            } else {
                p.remove(K.domicilioLat)
                p.remove(K.domicilioLon)
            }
        }
    }

    suspend fun marcarServidorOk() {
        context.smreDataStore.edit { p ->
            p[K.servidorOk] = true
            p[K.registroPendiente] = false
            p.remove(K.codigoActivacion)
        }
    }

    suspend fun guardarToken(token: String, expiraEn: Long) {
        context.smreDataStore.edit { p ->
            p[K.token] = token
            p[K.tokenExpira] = expiraEn
        }
    }

    suspend fun token(): String? = context.smreDataStore.data.first()[K.token]

    suspend fun tokenExpira(): Long = context.smreDataStore.data.first()[K.tokenExpira] ?: 0L

    suspend fun limpiarToken() {
        context.smreDataStore.edit { p ->
            p.remove(K.token)
            p.remove(K.tokenExpira)
        }
    }

    suspend fun guardarServidor(url: String) {
        context.smreDataStore.edit { p -> p[K.servidor] = url }
    }

    suspend fun servidorActual(): String =
        context.smreDataStore.data.first()[K.servidor] ?: BuildConfig.API_BASE_URL

    /** Borra por completo el registro local (solo para demostración o soporte técnico). */
    suspend fun limpiarRegistro() {
        context.smreDataStore.edit { it.clear() }
    }
}
