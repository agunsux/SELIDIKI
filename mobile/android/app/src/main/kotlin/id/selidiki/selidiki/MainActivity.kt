package id.selidiki.selidiki

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var channel: MethodChannel? = null
    private var ready = false
    private var dictation: MethodChannel.Result? = null
    private var recognizer: SpeechRecognizer? = null
    private var permissionResult: MethodChannel.Result? = null

    private fun takeText(): String? {
        val source = intent ?: return null
        if (source.type != "text/plain") return null
        val key = when (source.action) {
            Intent.ACTION_SEND -> Intent.EXTRA_TEXT
            Intent.ACTION_PROCESS_TEXT -> Intent.EXTRA_PROCESS_TEXT
            else -> return null
        }
        val value = try { source.getCharSequenceExtra(key)?.toString() } catch (_: RuntimeException) { null }
        source.removeExtra(key)
        return value?.takeIf { it.length <= 10000 }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (ready) {
            dispatchLocal()
            takeText()?.let { channel?.invokeMethod("sharedText", it) }
        }
    }

    private fun dispatchLocal() {
        if (intent.action == ShieldAlerts.DETAIL) {
            channel?.invokeMethod(
                "localDetail",
                listOf(intent.getStringExtra("reason")?.take(120), intent.getStringExtra("indicator")?.take(253))
            )
            intent.action = null
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "id.selidiki.selidiki/shield").setMethodCallHandler { call, r ->
            try {
                val listener = android.content.ComponentName(this, SelidikiNotificationShieldService::class.java)
                val access = android.provider.Settings.Secure.getString(contentResolver, "enabled_notification_listeners")
                    .orEmpty()
                    .split(':')
                    .any { android.content.ComponentName.unflattenFromString(it) == listener }
                when (call.method) {
                    "status" -> r.success(
                        mapOf(
                            "chat" to (access && shield.getBoolean("shield_notif_enabled", false)),
                            "access" to access,
                            "alerts" to ShieldAlerts.available(this),
                            "count" to shield.getInt("count", 0),
                            "lastScan" to shield.getLong("lastScan", 0)
                        )
                    )
                    "alerts" -> if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && permissionResult == null) {
                        permissionResult = r
                        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 160)
                    } else {
                        r.success(ShieldAlerts.available(this))
                    }
                    "chat" -> {
                        val on = call.arguments == true
                        shield.edit().putBoolean("shield_notif_enabled", on).apply()
                        if (on && !access) startActivity(Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                        r.success(true)
                    }
                    "snapshot" -> {
                        val edit = shield.edit()
                        for (k in listOf("names", "domains")) {
                            edit.putStringSet(
                                k,
                                call.argument<List<String>>(k).orEmpty().map { it.trim().lowercase() }.filter { it.isNotBlank() }.toSet()
                            )
                        }
                        edit.apply()
                        r.success(true)
                    }
                    "simulate" -> r.success(ShieldAlerts.show(this, "simulasi indikasi file aplikasi (.apk)", ".apk", true))
                    else -> r.notImplemented()
                }
            } catch (_: RuntimeException) {
                r.error("unavailable", "Fitur sistem tidak tersedia.", null)
            }
        }
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "id.selidiki.selidiki/native").apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "takeSharedText" -> {
                        ready = true
                        dispatchLocal()
                        result.success(takeText())
                    }
                    "share" -> {
                        val message = call.arguments as? String
                        if (message == null || message.length > 2000) {
                            result.error("invalid", "Kartu tidak tersedia.", null)
                        } else {
                            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, message)
                            startActivity(Intent.createChooser(send, "Bagikan kartu SELIDIKI"))
                            result.success(null)
                        }
                    }
                    "dictate" -> dictate(result)
                    else -> result.notImplemented()
                }
            }
        }
    }

    private fun dictate(result: MethodChannel.Result) {
        if (dictation != null) {
            result.error("busy", "Dikte sedang berjalan.", null)
            return
        }
        if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
            result.error("offline_unavailable", "Pengenal suara bawaan perangkat (on-device) Bahasa Indonesia belum tersedia di HP ini. Silakan ketik atau tempel.", null)
            return
        }
        dictation = result
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 159)
        } else {
            startDictation()
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 160) {
            permissionResult?.success(ShieldAlerts.available(this))
            permissionResult = null
        }
        if (requestCode == 159 && dictation != null) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startDictation()
            else finishDictation(error = "Izin mikrofon tidak diberikan.")
        }
    }

    private fun finishDictation(value: String? = null, error: String? = null) {
        val result = dictation
        dictation = null
        val engine = recognizer
        recognizer = null
        engine?.destroy()
        if (error == null) result?.success(value) else result?.error("dictation", error, null)
    }

    private fun startDictation() {
        if (Build.VERSION.SDK_INT < 31) {
            finishDictation(error = "Dikte bawaan perangkat memerlukan Android 12 atau lebih baru.")
            return
        }
        try {
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onError(error: Int) = finishDictation(error = "Dikte gagal. Pastikan paket bahasa Indonesia tersedia pada pengenal suara perangkat.")
                    override fun onResults(results: Bundle?) = finishDictation(results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull())
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }
            recognizer?.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "id-ID")
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            })
        } catch (_: RuntimeException) {
            finishDictation(error = "Dikte suara tidak tersedia di perangkat ini.")
        }
    }

    override fun onStop() {
        if (recognizer != null) finishDictation(error = "Dikte dihentikan saat aplikasi tidak aktif.")
        super.onStop()
    }

    override fun onDestroy() {
        finishDictation()
        channel?.setMethodCallHandler(null)
        channel = null
        super.onDestroy()
    }
}
