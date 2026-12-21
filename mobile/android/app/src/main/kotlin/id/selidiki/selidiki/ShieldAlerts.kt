package id.selidiki.selidiki

import android.app.*
import android.content.*
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

internal val Context.shield get() = getSharedPreferences("shield", Context.MODE_PRIVATE)
internal object ShieldAlerts {
    const val DETAIL = "id.selidiki.LOCAL_DETAIL"
    private const val channel = "shield_threats"
    fun available(c: Context): Boolean {
        val manager = c.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(channel, "Perisai Notifikasi SELIDIKI", NotificationManager.IMPORTANCE_HIGH))
            if (manager.getNotificationChannel(channel).importance == NotificationManager.IMPORTANCE_NONE) return false
        }
        return NotificationManagerCompat.from(c).areNotificationsEnabled()
    }
    fun show(c: Context, reason: String, indicator: String, simulation: Boolean = false): Boolean {
        if (!available(c)) return false
        val target = Intent(c, MainActivity::class.java).setAction(DETAIL).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("reason", reason).putExtra("indicator", indicator)
        val id = if (simulation) 11 else 12
        val open = PendingIntent.getActivity(c, id, target, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val message = "Indikasi $reason. Periksa dahulu di SELIDIKI sebelum bertindak."
        val notification = NotificationCompat.Builder(c, channel).setSmallIcon(R.drawable.ic_shield)
            .setContentTitle(if (simulation) "Simulasi • Perisai Notifikasi SELIDIKI" else "Peringatan Perisai SELIDIKI").setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText(message)).setColor(0xffad2c25.toInt()).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setContentIntent(open)
            .addAction(R.drawable.ic_shield, "Buka Detail di SELIDIKI", open).setAutoCancel(true).build()
        return runCatching { c.getSystemService(NotificationManager::class.java).notify(id, notification); true }.getOrDefault(false)
    }
}
