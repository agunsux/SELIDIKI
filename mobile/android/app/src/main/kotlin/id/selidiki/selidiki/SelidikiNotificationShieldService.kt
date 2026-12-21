package id.selidiki.selidiki

import android.app.Notification
import android.os.SystemClock
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.security.MessageDigest

class SelidikiNotificationShieldService : NotificationListenerService() {
    private val packages = setOf("com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "com.google.android.apps.messaging")
    private val seen = LinkedHashMap<List<Byte>,Long>()
    override fun onNotificationPosted(s: StatusBarNotification) {
        if (!shield.getBoolean("shield_notif_enabled",false) || s.packageName == packageName || s.isOngoing ||
            (s.packageName !in packages && s.packageName != Telephony.Sms.getDefaultSmsPackage(this))) return
        val n = s.notification
        val e = n.extras ?: return
        if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0 || e.getBoolean("android.isGroupConversation") || e.getCharSequence("android.conversationTitle") != null || n.category in setOf(Notification.CATEGORY_SERVICE,Notification.CATEGORY_SYSTEM,Notification.CATEGORY_CALL)) return
        val text = (e.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: e.getCharSequence(Notification.EXTRA_TEXT))?.take(4096)?.toString() ?: return
        val now = SystemClock.elapsedRealtime()
        seen.entries.removeAll { now - it.value >= 60000 }
        val hash = MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).toList()
        if (hash in seen) return
        if (seen.size >= 1024) seen.remove(seen.keys.first())
        seen[hash] = now
        val result = LocalScamShieldEngine.analyze(text, shield.getStringSet("names",emptySet()).orEmpty(), shield.getStringSet("domains",emptySet()).orEmpty())
        val edit = shield.edit().putLong("lastScan",System.currentTimeMillis())
        if (result.shouldAlert && ShieldAlerts.show(this,result.primaryReason,result.triggerIndicator)) edit.putInt("count",shield.getInt("count",0)+1)
        edit.apply()
    }
}