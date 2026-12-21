package id.selidiki.selidiki

import org.junit.Assert.*
import org.junit.Test

class LocalScamShieldEngineTest {
    private fun alerts(text: String) = LocalScamShieldEngine.analyze(text).shouldAlert

    @Test fun attachments() {
        for (t in listOf("undangan nikah.APK", "resi paket.apk")) {
            val res = LocalScamShieldEngine.analyze(t)
            assertTrue(t, res.shouldAlert)
            assertEquals(".apk", res.triggerIndicator)
        }
    }

    @Test fun phishing() {
        for (t in listOf(
            "https://bri.co.id.example.test",
            "https://login-bca.example.test",
            "Cek saldo DANA di https://dana-klaim.xyz segera"
        )) {
            assertTrue(t, alerts(t))
        }
    }

    @Test fun officialDomainsIgnored() {
        for (t in listOf(
            "https://ib.bri.co.id",
            "https://www.bca.co.id",
            "https://dana.id/bantuan",
            "https://www.ojk.go.id"
        )) {
            assertFalse(t, alerts(t))
        }
    }

    @Test fun secretRequest() {
        for (t in listOf(
            "tolong kirim kode OTP sekarang",
            "Mohon infokan PIN rekening Anda segera",
            "Segera sebutkan CVV kartu untuk verifikasi"
        )) {
            assertTrue(t, alerts(t))
        }
    }

    @Test fun satgasPastiDirectory() {
        val res = LocalScamShieldEngine.analyze("Gabung Dana Fiktif!", setOf("dana fiktif"))
        assertTrue(res.shouldAlert)
        assertEquals("dana fiktif", res.triggerIndicator)
        assertTrue(res.primaryReason.contains("Satgas PASTI"))
    }

    @Test fun urgentShortenerAndTransfer() {
        assertTrue(alerts("Akun Anda terblokir! Segera klik https://bit.ly/cek123"))
        assertTrue(alerts("Segera transfer sebelum rekening terblokir"))
    }

    @Test fun normalChatNoFalsePositive() {
        for (t in listOf(
            "Makan siang yuk",
            "Resi paket sudah sampai",
            "Jangan bagikan OTP Anda",
            "Tidak boleh kirim PIN ke siapa pun",
            "Tolong kirim pin lokasi sekarang",
            "Baca artikel di https://bridge.example.com"
        )) {
            assertFalse(t, alerts(t))
        }
    }
}
