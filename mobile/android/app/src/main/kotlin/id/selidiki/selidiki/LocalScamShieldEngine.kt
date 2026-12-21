package id.selidiki.selidiki

import java.net.URI

data class ShieldDetectionResult(val riskScore: Int, val primaryReason: String, val triggerIndicator: String) {
    val shouldAlert get() = riskScore >= 70
    val level get() = if (shouldAlert) "TINGGI" else "DASAR"
}

object LocalScamShieldEngine {
    private val apk = Regex("""\.apk\b""")
    private val urgent = Regex("""\b(segera|sekarang|mendesak|darurat|batas waktu|terblokir|dibekukan)\b""")
    private val brandPattern = "bri|bca|mandiri|bni|bsi|dana|ovo|gopay|shopeepay|ojk"
    private val brandWord = Regex("""\b(?:$brandPattern)\b""")
    private val brandInHost = Regex("""(?<![a-z0-9])(?:$brandPattern)(?![a-z0-9])|(?:login|akun|verif|klaim|promo|update|secure|cs|admin)[-_.]?(?:$brandPattern)""")
    private val credential = Regex("""\b(kirim(?:kan)?|beri(?:kan)?|sebutkan|bagikan|masukkan|minta|infokan)\b.{0,30}\b(otp|pin|cvv)\b""")
    private val nonSecretPin = Regex("""\bpin\s+(?:lokasi|map|maps|alamat)\b""")
    private val negationPrefix = Regex("""\b(jangan|tidak boleh|dilarang|jgn)\s+(?:pernah\s+)?$""")
    private val official = setOf("bri.co.id", "bca.co.id", "bankmandiri.co.id", "bni.co.id", "bankbsi.co.id", "dana.id", "ovo.id", "gopay.co.id", "shopeepay.co.id", "ojk.go.id")
    private val shorteners = setOf("bit.ly", "t.co", "tinyurl.com", "s.id", "rb.gy")
    private val riskyTlds = setOf("xyz", "top", "click", "icu", "vip")
    private val links = Regex("""\b(?:https?://|www\.)[^\s<>]+""")

    fun analyze(raw: String, names: Set<String> = emptySet(), domains: Set<String> = emptySet()): ShieldDetectionResult {
        val t = raw.take(4096).lowercase()
        fun hit(reason: String, indicator: String) = ShieldDetectionResult(85, reason, indicator)

        // (a) Phishing / cloned links targeting banks, e-wallets, or OJK
        for (link in links.findAll(t)) {
            val url = link.value.trimEnd('.', ',', ')')
            val host = runCatching { URI(if (url.startsWith("www.")) "https://$url" else url).host }.getOrNull()?.trimEnd('.') ?: continue
            if ((official + domains).any { host == it || host.endsWith(".$it") }) continue
            if (brandInHost.containsMatchIn(host) ||
                brandWord.containsMatchIn(t) ||
                (urgent.containsMatchIn(t) && (host in shorteners || host.substringAfterLast('.') in riskyTlds))) {
                return hit("tautan berpotensi phishing atau kloning domain resmi", host)
            }
        }

        // (b) OTP/PIN/CVV requests (urgent or explicit request, excluding warnings and location pins)
        credential.findAll(t).forEach { match ->
            val code = match.groupValues[2].uppercase()
            val after = t.substring(match.range.last + 1)
            val before = t.substring(0, match.range.first)
            if (negationPrefix.containsMatchIn(before)) return@forEach
            if (code == "PIN" && nonSecretPin.containsMatchIn("pin$after")) return@forEach
            if (urgent.containsMatchIn(t) || match.groupValues[1] in setOf("kirim", "kirimkan", "sebutkan", "bagikan", "masukkan", "minta", "infokan")) {
                return hit("permintaan kode rahasia ($code) yang mendesak", code)
            }
        }

        // (c) Illegal entity name matching offline Satgas PASTI snapshot
        val words = " ${t.replace(Regex("[^\\p{L}\\p{N} ]"), " ")} "
        names.firstOrNull { it.length >= 4 && " $it " in words }?.let {
            return hit("kecocokan nama entitas ilegal (snapshot Satgas PASTI)", it)
        }

        // (d) Android application attachment (.apk) mentioned in notification
        if (apk.containsMatchIn(t)) return hit("indikasi nama file aplikasi (.apk)", ".apk")

        // Secondary urgent financial pressure pattern
        if (urgent.containsMatchIn(t) && ("transfer" in t || ("blokir" in t && "rekening" in t))) {
            return hit("desakan transaksi atau ancaman blokir rekening", "desakan")
        }

        return ShieldDetectionResult(0, "Tidak ada indikator risiko tinggi", "")
    }
}
