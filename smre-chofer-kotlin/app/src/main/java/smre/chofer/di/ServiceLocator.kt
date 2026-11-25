package smre.chofer.di

import android.content.Context
import smre.chofer.data.local.DbHelper
import smre.chofer.data.prefs.RegistroStore
import smre.chofer.data.remote.SmreApi
import smre.chofer.data.repo.SmreRepository

/**
 * Contenedor de dependencias mínimo (sin Hilt): una sola instancia por proceso.
 */
object ServiceLocator {

    private lateinit var appContext: Context

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    val db: DbHelper by lazy { DbHelper(appContext) }
    val store: RegistroStore by lazy { RegistroStore(appContext) }
    val api: SmreApi by lazy { SmreApi(store) }
    val repo: SmreRepository by lazy { SmreRepository(appContext, store, db, api) }
}
