package smre.chofer.data.local

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import smre.chofer.data.AlertaLocal
import smre.chofer.data.EventoMaleta
import smre.chofer.data.Punto

/**
 * Cola local SQLite (offline-first). Guarda cada punto GPS antes de intentar
 * enviarlo, además de alertas y eventos de maletas pendientes.
 */
class DbHelper(context: Context) :
    SQLiteOpenHelper(context.applicationContext, "smre_chofer.db", null, 2) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE puntos (
                id TEXT PRIMARY KEY,
                chofer_id TEXT NOT NULL,
                ruta_id TEXT,
                dispositivo_id TEXT NOT NULL,
                lat REAL NOT NULL,
                lon REAL NOT NULL,
                altitud REAL,
                velocidad_kmh REAL NOT NULL,
                precision_m REAL,
                bateria INTEGER,
                conectado INTEGER NOT NULL,
                ts INTEGER NOT NULL,
                enviado INTEGER NOT NULL DEFAULT 0,
                simulado INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_puntos_enviado ON puntos (enviado, ts)")
        db.execSQL("CREATE INDEX idx_puntos_ts ON puntos (ts DESC)")

        db.execSQL(
            """
            CREATE TABLE alertas (
                id TEXT PRIMARY KEY,
                tipo TEXT NOT NULL,
                severidad TEXT NOT NULL,
                mensaje TEXT NOT NULL,
                lat REAL,
                lon REAL,
                ts INTEGER NOT NULL,
                enviada INTEGER NOT NULL DEFAULT 0,
                leida INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_alertas_ts ON alertas (ts DESC)")

        db.execSQL(
            """
            CREATE TABLE maletas (
                id TEXT PRIMARY KEY,
                codigo TEXT NOT NULL,
                tipo TEXT NOT NULL,
                lat REAL,
                lon REAL,
                recinto TEXT,
                observaciones TEXT,
                foto_path TEXT,
                ts INTEGER NOT NULL,
                enviado INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // v2: marca de ubicación simulada en los puntos (se conserva la cola).
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE puntos ADD COLUMN simulado INTEGER NOT NULL DEFAULT 0")
        }
    }

    // ---------------------------------------------------------------- puntos

    fun insertarPunto(p: Punto) {
        val values = ContentValues().apply {
            put("id", p.id)
            put("chofer_id", p.choferId)
            put("ruta_id", p.rutaId)
            put("dispositivo_id", p.dispositivoId)
            put("lat", p.lat)
            put("lon", p.lon)
            put("altitud", p.altitud)
            put("velocidad_kmh", p.velocidadKmh)
            put("precision_m", p.precisionM)
            put("bateria", p.bateria)
            put("conectado", if (p.conectado) 1 else 0)
            put("ts", p.ts)
            put("enviado", if (p.enviado) 1 else 0)
            put("simulado", if (p.simulado) 1 else 0)
        }
        writableDatabase.insertWithOnConflict("puntos", null, values, SQLiteDatabase.CONFLICT_IGNORE)
    }

    fun pendientes(limite: Int = 200): List<Punto> =
        readableDatabase.rawQuery(
            "SELECT * FROM puntos WHERE enviado = 0 ORDER BY ts ASC LIMIT ?",
            arrayOf(limite.toString()),
        ).use { c -> c.mapPuntos() }

    fun marcarEnviados(ids: List<String>) {
        if (ids.isEmpty()) return
        val db = writableDatabase
        db.beginTransaction()
        try {
            ids.forEach { id ->
                val values = ContentValues().apply { put("enviado", 1) }
                db.update("puntos", values, "id = ?", arrayOf(id))
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun contarPendientes(): Int = contar("SELECT COUNT(*) FROM puntos WHERE enviado = 0")

    fun contarTotal(): Int = contar("SELECT COUNT(*) FROM puntos")

    fun ultimos(limite: Int = 120): List<Punto> =
        readableDatabase.rawQuery(
            "SELECT * FROM puntos ORDER BY ts DESC LIMIT ?",
            arrayOf(limite.toString()),
        ).use { c -> c.mapPuntos() }

    /** Puntos de un intervalo [desde, hasta), en orden, para la cronología sin conexión. */
    fun puntosEntre(desde: Long, hasta: Long): List<Punto> =
        readableDatabase.rawQuery(
            "SELECT * FROM puntos WHERE ts >= ? AND ts < ? ORDER BY ts ASC",
            arrayOf(desde.toString(), hasta.toString()),
        ).use { c -> c.mapPuntos() }

    /** Primer y último instante guardados (null si no hay puntos). */
    fun rangoPuntos(): Pair<Long, Long>? =
        readableDatabase.rawQuery("SELECT MIN(ts), MAX(ts) FROM puntos", null).use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) to c.getLong(1) else null
        }

    /** Eventos de maletas registrados en este celular en [desde, hasta). */
    fun maletasEntre(desde: Long, hasta: Long): List<Triple<String, String, Long>> =
        readableDatabase.rawQuery(
            "SELECT codigo, tipo, ts FROM maletas WHERE ts >= ? AND ts < ? ORDER BY ts ASC",
            arrayOf(desde.toString(), hasta.toString()),
        ).use { c ->
            buildList { while (c.moveToNext()) add(Triple(c.getString(0), c.getString(1), c.getLong(2))) }
        }

    fun limpiarPuntosSincronizados(antesDe: Long) {
        writableDatabase.delete("puntos", "enviado = 1 AND ts < ?", arrayOf(antesDe.toString()))
    }

    // --------------------------------------------------------------- alertas

    fun insertarAlerta(a: AlertaLocal) {
        val values = ContentValues().apply {
            put("id", a.id)
            put("tipo", a.tipo)
            put("severidad", a.severidad)
            put("mensaje", a.mensaje)
            put("lat", a.lat)
            put("lon", a.lon)
            put("ts", a.ts)
            put("enviada", if (a.enviada) 1 else 0)
            put("leida", if (a.leida) 1 else 0)
        }
        writableDatabase.insertWithOnConflict("alertas", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun alertas(limite: Int = 100): List<AlertaLocal> =
        readableDatabase.rawQuery(
            "SELECT * FROM alertas ORDER BY ts DESC LIMIT ?",
            arrayOf(limite.toString()),
        ).use { c -> c.mapAlertas() }

    fun alertasPendientes(limite: Int = 50): List<AlertaLocal> =
        readableDatabase.rawQuery(
            "SELECT * FROM alertas WHERE enviada = 0 ORDER BY ts ASC LIMIT ?",
            arrayOf(limite.toString()),
        ).use { c -> c.mapAlertas() }

    fun hayAlertaReciente(tipo: String, desde: Long): Boolean =
        readableDatabase.rawQuery(
            "SELECT COUNT(*) FROM alertas WHERE tipo = ? AND ts >= ?",
            arrayOf(tipo, desde.toString()),
        ).use { c -> c.moveToFirst() && c.getInt(0) > 0 }

    fun contarAlertas(): Int = contar("SELECT COUNT(*) FROM alertas")

    fun contarAlertasSinLeer(): Int = contar("SELECT COUNT(*) FROM alertas WHERE leida = 0")

    fun marcarAlertaLeida(id: String) {
        val values = ContentValues().apply { put("leida", 1) }
        writableDatabase.update("alertas", values, "id = ?", arrayOf(id))
    }

    fun marcarTodasLeidas() {
        val values = ContentValues().apply { put("leida", 1) }
        writableDatabase.update("alertas", values, "leida = 0", null)
    }

    fun marcarAlertaEnviada(id: String) {
        val values = ContentValues().apply { put("enviada", 1) }
        writableDatabase.update("alertas", values, "id = ?", arrayOf(id))
    }

    // -------------------------------------------------------------- maletas

    fun insertarMaletaPendiente(e: EventoMaleta) {
        val values = ContentValues().apply {
            put("id", e.id)
            put("codigo", e.codigo)
            put("tipo", e.tipo)
            put("lat", e.lat)
            put("lon", e.lon)
            put("recinto", e.recinto)
            put("observaciones", e.observaciones)
            put("foto_path", e.fotoPath)
            put("ts", e.ts)
            put("enviado", if (e.enviado) 1 else 0)
        }
        writableDatabase.insertWithOnConflict("maletas", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun maletasPendientes(limite: Int = 30): List<EventoMaleta> =
        readableDatabase.rawQuery(
            "SELECT * FROM maletas WHERE enviado = 0 ORDER BY ts ASC LIMIT ?",
            arrayOf(limite.toString()),
        ).use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(
                        EventoMaleta(
                            id = c.getString(c.getColumnIndexOrThrow("id")),
                            codigo = c.getString(c.getColumnIndexOrThrow("codigo")),
                            tipo = c.getString(c.getColumnIndexOrThrow("tipo")),
                            lat = c.nullDouble("lat"),
                            lon = c.nullDouble("lon"),
                            recinto = c.nullString("recinto"),
                            observaciones = c.nullString("observaciones"),
                            fotoPath = c.nullString("foto_path"),
                            ts = c.getLong(c.getColumnIndexOrThrow("ts")),
                            enviado = c.getInt(c.getColumnIndexOrThrow("enviado")) == 1,
                        ),
                    )
                }
            }
        }

    fun contarMaletasPendientes(): Int = contar("SELECT COUNT(*) FROM maletas WHERE enviado = 0")

    fun marcarMaletaEnviada(id: String) {
        val values = ContentValues().apply { put("enviado", 1) }
        writableDatabase.update("maletas", values, "id = ?", arrayOf(id))
    }

    fun eliminarMaletaPendiente(id: String) {
        writableDatabase.delete("maletas", "id = ?", arrayOf(id))
    }

    // --------------------------------------------------------------- helpers

    fun limpiarTodo() {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("puntos", null, null)
            db.delete("alertas", null, null)
            db.delete("maletas", null, null)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun contar(sql: String): Int =
        readableDatabase.rawQuery(sql, null).use { c ->
            if (c.moveToFirst()) c.getInt(0) else 0
        }

    private fun Cursor.nullString(col: String): String? {
        val i = getColumnIndexOrThrow(col)
        return if (isNull(i)) null else getString(i)
    }

    private fun Cursor.nullDouble(col: String): Double? {
        val i = getColumnIndexOrThrow(col)
        return if (isNull(i)) null else getDouble(i)
    }

    private fun Cursor.mapPuntos(): List<Punto> = buildList {
        while (moveToNext()) {
            add(
                Punto(
                    id = getString(getColumnIndexOrThrow("id")),
                    choferId = getString(getColumnIndexOrThrow("chofer_id")),
                    rutaId = nullString("ruta_id"),
                    dispositivoId = getString(getColumnIndexOrThrow("dispositivo_id")),
                    lat = getDouble(getColumnIndexOrThrow("lat")),
                    lon = getDouble(getColumnIndexOrThrow("lon")),
                    altitud = nullDouble("altitud"),
                    velocidadKmh = getDouble(getColumnIndexOrThrow("velocidad_kmh")),
                    precisionM = nullDouble("precision_m"),
                    bateria = getColumnIndexOrThrow("bateria").let { if (isNull(it)) null else getInt(it) },
                    conectado = getInt(getColumnIndexOrThrow("conectado")) == 1,
                    ts = getLong(getColumnIndexOrThrow("ts")),
                    enviado = getInt(getColumnIndexOrThrow("enviado")) == 1,
                    simulado = getColumnIndex("simulado").let { it >= 0 && getInt(it) == 1 },
                ),
            )
        }
    }

    private fun Cursor.mapAlertas(): List<AlertaLocal> = buildList {
        while (moveToNext()) {
            add(
                AlertaLocal(
                    id = getString(getColumnIndexOrThrow("id")),
                    tipo = getString(getColumnIndexOrThrow("tipo")),
                    severidad = getString(getColumnIndexOrThrow("severidad")),
                    mensaje = getString(getColumnIndexOrThrow("mensaje")),
                    lat = nullDouble("lat"),
                    lon = nullDouble("lon"),
                    ts = getLong(getColumnIndexOrThrow("ts")),
                    enviada = getInt(getColumnIndexOrThrow("enviada")) == 1,
                    leida = getInt(getColumnIndexOrThrow("leida")) == 1,
                ),
            )
        }
    }
}
