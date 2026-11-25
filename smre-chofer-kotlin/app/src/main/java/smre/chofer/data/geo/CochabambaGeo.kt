package smre.chofer.data.geo

/**
 * División político-electoral de Cochabamba precargada en la app.
 *
 * Fuente: separata oficial del OEP Cochabamba (elecciones generales 2025).
 * 9 circunscripciones uninominales (20–28), 16 provincias y 48 municipios.
 *
 * El registro del responsable usa esta jerarquía:
 * circunscripción → municipios disponibles → provincia (se completa sola).
 */
data class Municipio(
    val codigo: String,
    val provincia: String,
    val nombre: String,
    val circunscripcion: Int,
    val activo: Boolean = true,
)

data class Circunscripcion(
    val numero: Int,
    val municipios: List<Municipio>,
)

object CochabambaGeo {

    /** 48 municipios del departamento, agrupados por circunscripción. */
    val municipios: List<Municipio> = listOf(
        // Circunscripción 20 — Cercado (distritos de la ciudad de Cochabamba)
        Municipio("CBA-20-01", "Cercado", "Cochabamba", 20),

        // Circunscripción 21 — Cercado (área rural / distritos del valle)
        Municipio("CBA-21-01", "Cercado", "Cochabamba", 21),

        // Circunscripción 22 — Cercado + Colcapirhua
        Municipio("CBA-22-01", "Cercado", "Cochabamba", 22),
        Municipio("CBA-22-02", "Quillacollo", "Colcapirhua", 22),

        // Circunscripción 23 — Sacaba
        Municipio("CBA-23-01", "Chapare", "Sacaba", 23),

        // Circunscripción 24 — Trópico de Cochabamba
        Municipio("CBA-24-01", "Chapare", "Shinahota", 24),
        Municipio("CBA-24-02", "Chapare", "Puerto Villarroel", 24),
        Municipio("CBA-24-03", "Chapare", "Villa Tunari", 24),
        Municipio("CBA-24-04", "Chapare", "Chimoré", 24),

        // Circunscripción 25 — Cono sur, valles y trópico
        Municipio("CBA-25-01", "Arani", "Vacas", 25),
        Municipio("CBA-25-02", "Carrasco", "Pocona", 25),
        Municipio("CBA-25-03", "Tiraque", "Tiraque", 25),
        Municipio("CBA-25-04", "Chapare", "Colomi", 25),
        Municipio("CBA-25-05", "Mizque", "Alalay", 25),
        Municipio("CBA-25-06", "Campero", "Pasorapa", 25),
        Municipio("CBA-25-07", "Campero", "Omereque", 25),
        Municipio("CBA-25-08", "Carrasco", "Pojo", 25),
        Municipio("CBA-25-09", "Carrasco", "Totora", 25),
        Municipio("CBA-25-10", "Carrasco", "Entre Ríos", 25),
        Municipio("CBA-25-11", "Mizque", "Vila Vila", 25),
        Municipio("CBA-25-12", "Mizque", "Mizque", 25),
        Municipio("CBA-25-13", "Mizque", "Raqaypampa", 25),
        Municipio("CBA-25-14", "Campero", "Aiquile", 25),

        // Circunscripción 26 — Valle alto
        Municipio("CBA-26-01", "Esteban Arze", "Sacabamba", 26),
        Municipio("CBA-26-02", "Germán Jordán", "Toco", 26),
        Municipio("CBA-26-03", "Punata", "Villa Rivero", 26),
        Municipio("CBA-26-04", "Punata", "Tacachi", 26),
        Municipio("CBA-26-05", "Germán Jordán", "Cliza", 26),
        Municipio("CBA-26-06", "Capinota", "Sicaya", 26),
        Municipio("CBA-26-07", "Arani", "Arani", 26),
        Municipio("CBA-26-08", "Punata", "Punata", 26),
        Municipio("CBA-26-09", "Punata", "San Benito", 26),
        Municipio("CBA-26-10", "Germán Jordán", "Tolata", 26),
        Municipio("CBA-26-11", "Capinota", "Capinota", 26),
        Municipio("CBA-26-12", "Esteban Arze", "Arbieto", 26),
        Municipio("CBA-26-13", "Capinota", "Santiváñez", 26),
        Municipio("CBA-26-14", "Esteban Arze", "Tarata", 26),
        Municipio("CBA-26-15", "Esteban Arze", "Anzaldo", 26),
        Municipio("CBA-26-16", "Punata", "Cuchumuela", 26),

        // Circunscripción 27 — Noroeste y valles
        Municipio("CBA-27-01", "Ayopaya", "Cocapata", 27),
        Municipio("CBA-27-02", "Ayopaya", "Ayopaya", 27),
        Municipio("CBA-27-03", "Arque", "Arque", 27),
        Municipio("CBA-27-04", "Quillacollo", "Vinto", 27),
        Municipio("CBA-27-05", "Ayopaya", "Morochata", 27),
        Municipio("CBA-27-06", "Quillacollo", "Sipe Sipe", 27),
        Municipio("CBA-27-07", "Tapacarí", "Tapacarí", 27),
        Municipio("CBA-27-08", "Arque", "Tacopaya", 27),
        Municipio("CBA-27-09", "Bolívar", "Bolívar", 27),

        // Circunscripción 28 — Tiquipaya y Quillacollo
        Municipio("CBA-28-01", "Quillacollo", "Tiquipaya", 28),
        Municipio("CBA-28-02", "Quillacollo", "Quillacollo", 28),
    )

    /** Circunscripciones 20 a 28, ordenadas, con sus municipios. */
    val circunscripciones: List<Circunscripcion> =
        municipios.groupBy { it.circunscripcion }
            .toSortedMap()
            .map { (numero, lista) ->
                Circunscripcion(numero, lista.sortedBy { it.nombre })
            }

    /** Municipios disponibles para una circunscripción (vacío si no existe). */
    fun municipiosDe(circunscripcion: Int): List<Municipio> =
        municipios.filter { it.circunscripcion == circunscripcion }
            .sortedBy { it.nombre }

    /** Provincias presentes en una circunscripción, sin repetir. */
    fun provinciasDe(circunscripcion: Int): List<String> =
        municipiosDe(circunscripcion)
            .map { it.provincia }
            .distinct()
            .sorted()

    /** Provincia a la que pertenece un municipio (comparación sin acentos ni mayúsculas). */
    fun provinciaDe(municipio: String): String? =
        municipios.firstOrNull { normalizar(it.nombre) == normalizar(municipio) }?.provincia

    /** Ficha completa de un municipio por nombre. */
    fun municipioDe(nombre: String): Municipio? =
        municipios.firstOrNull { normalizar(it.nombre) == normalizar(nombre) }

    /** Búsqueda para el selector: acepta texto parcial. */
    fun buscar(texto: String, circunscripcion: Int? = null): List<Municipio> {
        val q = normalizar(texto)
        val base = if (circunscripcion == null) municipios else municipiosDe(circunscripcion)
        if (q.isEmpty()) return base
        return base.filter {
            normalizar(it.nombre).contains(q) || normalizar(it.provincia).contains(q)
        }
    }

    private fun normalizar(texto: String): String =
        texto.trim().lowercase()
            .replace("á", "a").replace("é", "e").replace("í", "i")
            .replace("ó", "o").replace("ú", "u").replace("ü", "u")
}
