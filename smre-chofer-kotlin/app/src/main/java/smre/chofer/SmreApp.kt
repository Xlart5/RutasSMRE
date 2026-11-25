package smre.chofer

import android.app.Application
import smre.chofer.di.ServiceLocator
import smre.chofer.sync.SyncScheduler

class SmreApp : Application() {
    override fun onCreate() {
        super.onCreate()
        ServiceLocator.init(this)
        SyncScheduler.programar(this)
    }
}
