package smre.chofer

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import smre.chofer.ui.AppViewModel
import smre.chofer.ui.RootScreen
import smre.chofer.ui.theme.SmreTheme

class MainActivity : ComponentActivity() {

    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            SmreTheme {
                RootScreen(vm)
            }
        }
        ocultarBarras()
    }

    /**
     * Pantalla completa: ni barra de estado ni barra de navegación. Se vuelve
     * a aplicar al recuperar el foco porque el sistema las restaura al volver
     * de otra app, de un diálogo o del teclado.
     */
    private fun ocultarBarras() {
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    override fun onResume() {
        super.onResume()
        ocultarBarras()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) ocultarBarras()
    }
}
