package smre.cdl

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import smre.cdl.ui.AccesoScreen
import smre.cdl.ui.CdlViewModel
import smre.cdl.ui.EscanearScreen
import smre.cdl.ui.theme.SmreTheme

class MainActivity : ComponentActivity() {

    private val vm: CdlViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            SmreTheme {
                val sesion by vm.sesion.collectAsState()
                if (sesion == null) {
                    AccesoScreen(vm)
                } else {
                    EscanearScreen(vm, sesion!!)
                }
            }
        }
        ocultarBarras()
    }

    /** Pantalla completa, igual que la app del responsable. */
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
