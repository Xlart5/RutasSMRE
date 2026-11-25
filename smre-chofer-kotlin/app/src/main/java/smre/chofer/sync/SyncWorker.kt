package smre.chofer.sync

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import smre.chofer.di.ServiceLocator
import java.util.concurrent.TimeUnit

/**
 * Sincronización en segundo plano: reintenta el registro del dispositivo,
 * renueva el token y sube los puntos y eventos de maletas pendientes.
 */
class SyncWorker(appContext: Context, params: WorkerParameters) :
    CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val store = ServiceLocator.store
        val repo = ServiceLocator.repo
        val reg = store.registroActual() ?: return Result.success()
        return try {
            val token = repo.asegurarToken(reg)
            if (token is smre.chofer.data.repo.TokenResult.Bloqueado) {
                return Result.failure()
            }
            repo.sincronizarTodo()
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        const val UNICO = "smre-sincronizacion-periodica"
    }
}

object SyncScheduler {

    fun programar(context: Context) {
        val restricciones = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val request = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(restricciones)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            SyncWorker.UNICO,
            ExistingPeriodicWorkPolicy.KEEP,
            request,
        )
    }

    fun ahora(context: Context) {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(
                Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build(),
            )
            .build()
        WorkManager.getInstance(context).enqueue(request)
    }
}
