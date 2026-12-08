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

    private fun takeText(): String? {
        val source = intent ?: return null
        if (source.action != Intent.ACTION_SEND || source.type != "text/plain") return null
        val value = try { source.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() } catch (_: RuntimeException) { null }
        source.removeExtra(Intent.EXTRA_TEXT)
        return value?.takeIf { it.length <= 10000 }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (ready) takeText()?.let { channel?.invokeMethod("sharedText", it) }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "id.selidiki.selidiki/native").apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "takeSharedText" -> { ready = true; result.success(takeText()) }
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
        if (dictation != null) { result.error("busy", "Dikte sedang berjalan.", null); return }
        if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
            result.error("offline_unavailable", "Dikte Indonesia lokal tidak tersedia di perangkat ini. Gunakan ketik atau tempel.", null)
            return
        }
        dictation = result
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 159)
        } else startDictation()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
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
        if (Build.VERSION.SDK_INT < 31) { finishDictation(error = "Dikte lokal memerlukan Android 12 atau lebih baru."); return }
        try {
            recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {}
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {}
                    override fun onError(error: Int) = finishDictation(error = "Dikte lokal gagal. Pastikan model suara Bahasa Indonesia tersedia.")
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
        } catch (_: RuntimeException) { finishDictation(error = "Dikte lokal tidak tersedia.") }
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
