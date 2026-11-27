package smre.chofer.ui.track

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color as AColor
import android.graphics.DashPathEffect
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.BitmapDrawable
import android.view.animation.LinearInterpolator
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Polyline

/**
 * Estilo visual compartido de los mapas (Recorrido y Ruta).
 *
 * Pines con volumen (sombra suave, degradado y aro blanco), punto de origen
 * con anillos y ruta en azul con borde blanco, brillo central y destellos
 * animados. Nada de líneas planas.
 */
internal enum class Glifo { NUMERO, ESTRELLA }

/** Pin clásico de mapa: cabeza redonda, punta inferior y sombra. */
internal fun pinParada(
    contexto: Context,
    numero: Int?,
    glifo: Glifo = Glifo.NUMERO,
): BitmapDrawable {
    val ancho = 132
    val alto = 172
    val bitmap = Bitmap.createBitmap(ancho, alto, Bitmap.Config.ARGB_8888)
    val lienzo = Canvas(bitmap)

    val cx = ancho / 2f
    val cy = 58f
    val radio = 42f
    val puntaY = alto - 12f

    val cabeza = Path().apply { addCircle(cx, cy, radio, Path.Direction.CW) }
    val cola = Path().apply {
        moveTo(cx - radio * 0.80f, cy + radio * 0.58f)
        lineTo(cx, puntaY)
        lineTo(cx + radio * 0.80f, cy + radio * 0.58f)
        close()
    }
    val pin = Path().apply { op(cabeza, cola, Path.Op.UNION) }

    // Sombra proyectada: da sensación de relieve sobre el mapa.
    val sombra = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = AColor.WHITE
        setShadowLayer(14f, 0f, 8f, AColor.argb(90, 10, 26, 51))
    }
    lienzo.drawPath(pin, sombra)

    // Degradado vertical: la cabeza toma luz, la punta se oscurece.
    val (arriba, abajo) = when {
        glifo == Glifo.ESTRELLA -> Pair("#3B82F6", "#1D4ED8")
        numero == 1 -> Pair("#E7C55A", "#B48A12")
        numero == 2 -> Pair("#3B82F6", "#1D4ED8")
        else -> Pair("#2B4A7D", "#0A1A33")
    }
    val relleno = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = LinearGradient(
            0f,
            cy - radio,
            0f,
            puntaY,
            AColor.parseColor(arriba),
            AColor.parseColor(abajo),
            Shader.TileMode.CLAMP,
        )
    }
    lienzo.drawPath(pin, relleno)

    // Aro blanco grueso, el detalle que hace que el pin "flote".
    val aro = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = AColor.WHITE
        strokeWidth = 8f
    }
    lienzo.drawPath(pin, aro)

    if (glifo == Glifo.ESTRELLA) {
        dibujarEstrella(lienzo, cx, cy, radio * 0.52f, AColor.WHITE)
    } else if (numero != null) {
        val texto = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = AColor.WHITE
            textSize = 46f
            textAlign = Paint.Align.CENTER
            isFakeBoldText = true
        }
        val y = cy - (texto.descent() + texto.ascent()) / 2f
        lienzo.drawText("$numero", cx, y, texto)
    }

    return BitmapDrawable(contexto.resources, bitmap)
}

private fun dibujarEstrella(lienzo: Canvas, cx: Float, cy: Float, radio: Float, color: Int) {
    val estrella = Path()
    for (i in 0 until 10) {
        val angulo = Math.toRadians((-90 + i * 36).toDouble())
        val r = if (i % 2 == 0) radio else radio * 0.45f
        val x = cx + (r * Math.cos(angulo)).toFloat()
        val y = cy + (r * Math.sin(angulo)).toFloat()
        if (i == 0) estrella.moveTo(x, y) else estrella.lineTo(x, y)
    }
    estrella.close()
    lienzo.drawPath(estrella, Paint(Paint.ANTI_ALIAS_FLAG).apply { this.color = color })
}

/** Marcador 3D diferenciado para recintos electorales.
 *
 * Un losango (rombo) extruido con volumen, degradado ámbar, aro blanco, luz
 * interna y sombra propia. Distinto de los pines azules numerados de la ruta.
 */
internal fun pinRecinto3d(contexto: Context): BitmapDrawable {
    val ancho = 96
    val alto = 122
    val bitmap = Bitmap.createBitmap(ancho, alto, Bitmap.Config.ARGB_8888)
    val lienzo = Canvas(bitmap)

    val cx = ancho / 2f
    val cy = 48f
    val r = 25f
    val prof = 8f // altura 3D

    fun losango(cxL: Float, cyL: Float, rL: Float): Path = Path().apply {
        moveTo(cxL, cyL - rL)
        lineTo(cxL + rL, cyL)
        lineTo(cxL, cyL + rL)
        lineTo(cxL - rL, cyL)
        close()
    }

    // Sombra proyectada en el suelo (anillo claro + disco oscuro difuso).
    lienzo.drawOval(
        RectF(cx - r * 0.9f, alto - 26f, cx + r * 0.9f, alto - 14f),
        Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.argb(70, 255, 255, 255) },
    )
    lienzo.drawOval(
        RectF(cx - r * 0.72f, alto - 23f, cx + r * 0.72f, alto - 16f),
        Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.argb(120, 15, 23, 42) },
    )

    // Cara lateral (extrusión) y punta que marca el punto exacto.
    val lateral = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.parseColor("#92400E") }
    lienzo.drawPath(losango(cx, cy + prof, r), lateral)
    val punta = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.parseColor("#78350F") }
    lienzo.drawPath(
        Path().apply {
            moveTo(cx - r * 0.35f, cy + r * 0.75f)
            lineTo(cx, cy + r + prof + 6f)
            lineTo(cx + r * 0.35f, cy + r * 0.75f)
            close()
        },
        punta,
    )

    // Cara superior con degradado ámbar (luz arriba-izquierda, sombra abajo).
    val relleno = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = LinearGradient(
            cx - r, cy - r, cx + r, cy + r,
            AColor.parseColor("#FCD34D"), AColor.parseColor("#B45309"),
            Shader.TileMode.CLAMP,
        )
    }
    lienzo.drawPath(losango(cx, cy, r), relleno)

    // Reflejo interior arriba-izquierda.
    lienzo.drawPath(
        Path().apply {
            moveTo(cx, cy - r)
            lineTo(cx + r * 0.45f, cy - r * 0.25f)
            lineTo(cx, cy + r * 0.15f)
            lineTo(cx - r * 0.45f, cy - r * 0.25f)
            close()
        },
        Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.argb(90, 255, 255, 255) },
    )

    // Aro blanco.
    lienzo.drawPath(
        losango(cx, cy, r),
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = AColor.WHITE
            strokeWidth = 5f
            strokeJoin = Paint.Join.ROUND
        },
    )

    return BitmapDrawable(contexto.resources, bitmap)
}

/** Punto de origen: anillos concéntricos azules, sin punta. */
internal fun pinOrigen(contexto: Context): BitmapDrawable {
    val tam = 128
    val bitmap = Bitmap.createBitmap(tam, tam, Bitmap.Config.ARGB_8888)
    val lienzo = Canvas(bitmap)
    val c = tam / 2f

    lienzo.drawCircle(
        c,
        c,
        54f,
        Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.argb(38, 29, 78, 216) },
    )
    lienzo.drawCircle(
        c,
        c,
        34f,
        Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.argb(70, 29, 78, 216) },
    )
    // Sombra del núcleo.
    lienzo.drawCircle(
        c,
        c + 2f,
        21f,
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = AColor.WHITE
            setShadowLayer(10f, 0f, 4f, AColor.argb(110, 10, 26, 51))
        },
    )
    lienzo.drawCircle(c, c, 20f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.WHITE })
    lienzo.drawCircle(
        c,
        c,
        20f,
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 5f
            color = AColor.WHITE
        },
    )
    lienzo.drawCircle(
        c,
        c,
        13f,
        Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AColor.parseColor("#1D4ED8") },
    )
    return BitmapDrawable(contexto.resources, bitmap)
}

/**
 * Dibuja la ruta por capas: halo, borde blanco, núcleo azul con brillo y
 * destellos animados. Devuelve el animador de los destellos (o null).
 */
internal fun dibujarRuta(
    mapa: MapView,
    puntos: List<GeoPoint>,
    animar: Boolean = true,
): ValueAnimator? {
    if (puntos.size < 2) return null

    fun trazo(color: Int, grosor: Float): Polyline = Polyline(mapa).apply {
        setPoints(puntos)
        outlinePaint.color = color
        outlinePaint.strokeWidth = grosor
        outlinePaint.strokeCap = Paint.Cap.ROUND
        outlinePaint.strokeJoin = Paint.Join.ROUND
        outlinePaint.isAntiAlias = true
        setGeodesic(true)
    }

    // Halo azul muy tenue: separa la ruta del mapa sin ensuciarla.
    mapa.overlays.add(trazo(AColor.argb(38, 37, 99, 235), 26f))
    // Borde blanco: el mismo recurso del mapa web.
    mapa.overlays.add(trazo(AColor.WHITE, 14f))
    // Núcleo azul.
    mapa.overlays.add(trazo(AColor.parseColor("#1D4ED8"), 9f))
    // Brillo interior (degradado simulado con un trazo más fino y claro).
    mapa.overlays.add(trazo(AColor.argb(210, 147, 197, 253), 3.4f))

    if (!animar) return null

    // Destellos que recorren la ruta: el "movimiento" del trazo.
    val intervalos = floatArrayOf(10f, 42f)
    val destellos = trazo(AColor.argb(190, 255, 255, 255), 3.2f).apply {
        outlinePaint.pathEffect = DashPathEffect(intervalos, 0f)
    }
    mapa.overlays.add(destellos)

    return ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 2200
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener { anim ->
            val fase = -(anim.animatedValue as Float) * 52f
            destellos.outlinePaint.pathEffect = DashPathEffect(intervalos, fase)
            mapa.invalidate()
        }
        start()
    }
}
