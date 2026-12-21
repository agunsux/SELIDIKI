// ignore: deprecated_member_use
import 'package:flutter/material.dart';

class OnboardingCards extends StatefulWidget {
  const OnboardingCards({
    required this.onDone,
    required this.onOpenShield,
    super.key,
  });

  final VoidCallback onDone;
  final VoidCallback onOpenShield;

  @override
  State<OnboardingCards> createState() => _OnboardingCardsState();
}

class _OnboardingCardsState extends State<OnboardingCards> {
  int step = 0;

  @override
  Widget build(BuildContext context) {
    final isFirst = step == 0;
    return Card(
      margin: const EdgeInsets.only(bottom: 14),
      color: const Color(0xffeef4ee),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Text(
                  'PANDUAN CEPAT · ${step + 1}/2',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.8,
                    color: Color(0xff165443),
                  ),
                ),
                const Spacer(),
                TextButton(
                  onPressed: widget.onDone,
                  child: const Text('Lewati'),
                ),
              ],
            ),
            const SizedBox(height: 4),
            if (isFirst) ...[
              const Text(
                'Cara Tercepat Cek Pesan, Link & Rekening',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              const Text(
                'Tekan tahan pesan WA → Bagikan → SELIDIKI. Bekerja tanpa izin notifikasi. Di aplikasi yang mendukung seleksi teks, Anda juga bisa sorot teks lalu pilih "Cek di SELIDIKI".',
              ),
            ] else ...[
              const Text(
                'Perisai Notifikasi (Opsional)',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              const Text(
                'Pemindaian 100% lokal di HP tanpa mengirim isi chat ke server. Tidak wajib diaktifkan. Catatan: Android 15+ dapat menyembunyikan notifikasi sensitif/OTP, chat yang sedang terbuka tidak terbaca, dan penghemat baterai di beberapa merek HP dapat menghentikan layanan latar.',
              ),
            ],
            const SizedBox(height: 10),
            Row(
              children: [
                if (!isFirst)
                  TextButton(
                    onPressed: widget.onOpenShield,
                    child: const Text('Atur Perisai'),
                  ),
                const Spacer(),
                if (!isFirst)
                  TextButton(
                    onPressed: () => setState(() => step = 0),
                    child: const Text('Kembali'),
                  ),
                FilledButton(
                  onPressed: () {
                    if (isFirst) {
                      setState(() => step = 1);
                    } else {
                      widget.onDone();
                    }
                  },
                  child: Text(isFirst ? 'Lanjut' : 'Selesai'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
