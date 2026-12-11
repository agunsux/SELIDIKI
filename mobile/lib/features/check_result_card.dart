// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/mobile_models.dart';

class CheckResultCard extends StatelessWidget {
  const CheckResultCard({required this.result, super.key});
  final CheckResult result;

  @override
  Widget build(BuildContext context) {
    final (color, icon) = switch (result.verdict) {
      Verdict.legal => (const Color(0xff176349), Icons.verified_outlined),
      Verdict.illegal ||
      Verdict.highRisk => (const Color(0xff981f30), Icons.warning_amber),
      Verdict.impersonation => (
        const Color(0xff8b4106),
        Icons.gpp_maybe_outlined,
      ),
      _ => (const Color(0xff3e4752), Icons.info_outline),
    };
    const breakdown = {
      'base': 'Dasar',
      'content': 'Konten',
      'reports': 'Laporan / indikator',
      'velocity': 'Lonjakan laporan',
    };
    final sources = <String, Set<String>>{};
    for (final source in [...result.sources, ...result.matches]) {
      final type = text(source['sourceType']);
      final scope = text(source['scope']);
      final group = switch (type) {
        'regulatory_whitelist' => 'Direktori regulator',
        'regulatory_list' || 'community' => 'Lokal Indonesia',
        'threat_feed' => 'Indikator global',
        _ => switch (scope) {
          'indonesia_local' => 'Lokal Indonesia',
          'global_threat_intel' => 'Indikator global',
          _ => 'Analisis SELIDIKI',
        },
      };
      final label = text(
        source['label'],
        text(source['sourceLabel'], text(source['source'])),
      );
      final reference = text(source['externalRef']);
      if (label.isNotEmpty)
        sources
            .putIfAbsent(group, () => {})
            .add(reference.isEmpty ? label : '$label — $reference');
    }
    final details = text(result.risk['displayMessage']);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, color: color),
            const SizedBox(height: 6),
            Text(
              result.title,
              style: Theme.of(context).textTheme.titleLarge
                  ?.copyWith(color: color, fontWeight: FontWeight.bold),
            ),
            if (result.verdict == Verdict.legal) ...[
              Text(
                [
                  result.verified.name,
                  result.verified.company,
                ].where((v) => v.isNotEmpty).join(' · '),
              ),
              Text(
                result.verified.domains.isEmpty
                    ? 'Domain resmi tidak tercatat pada snapshot.'
                    : 'Domain resmi: ${result.verified.domains.join(', ')}',
              ),
              const Text(
                'Cocokkan alamat resmi. Waspadai akun dan domain kloning.',
              ),
            ],
            if (result.warning.isNotEmpty) Text(result.warning),
            if (details.isNotEmpty && result.verdict != Verdict.unreported)
              Text(details),
            if (text(result.json['merchant_notice']).isNotEmpty)
              Text(text(result.json['merchant_notice'])),
            if (result.verifiedMerchant case final merchant?)
              Card(
                color: const Color(0xffe7f4ec),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Penjual Terverifikasi SELIDIKI',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          color: Color(0xff176349),
                        ),
                      ),
                      Text(merchant.name),
                      Text(
                        'Diverifikasi: ${MaterialLocalizations.of(context).formatMediumDate(merchant.verifiedAt.toUtc().add(const Duration(hours: 7)))} WIB',
                      ),
                      const Text(
                        'Belum ada laporan aktif tercatat. Bukan jaminan transaksi.',
                      ),
                      TextButton(
                        onPressed: () async {
                          try {
                            if (await launchUrl(
                              merchant.profile,
                              mode: LaunchMode.externalApplication,
                            ))
                              return;
                          } on PlatformException {
                            // The external browser may be unavailable.
                          }
                          if (context.mounted)
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Tidak dapat membuka profil verifikasi.',
                                ),
                              ),
                            );
                        },
                        child: const Text('Lihat Profil Verifikasi'),
                      ),
                    ],
                  ),
                ),
              ),
            if (result.accountName.isNotEmpty)
              Text('Nama rekening (tersamar): ${result.accountName}'),
            if (object(result.json['entity'])['type'] == 'BANK_ACCOUNT' &&
                result.accountName.isEmpty)
              const Text(
                'Pengecekan ini tidak memvalidasi nama pemilik rekening.',
              ),
            const Divider(),
            Text(
              'Transparansi skor · ${result.risk['score'] ?? '—'} / 100',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            Wrap(
              spacing: 8,
              children: [
                for (final e in breakdown.entries)
                  Chip(
                    label: Text(
                      '${e.value}: ${result.breakdown[e.key] ?? '—'}',
                    ),
                  ),
              ],
            ),
            const Text(
              'Komponen adalah sinyal, bukan probabilitas. Skor akhir dapat memakai nilai tertinggi atau batas 0–100.',
            ),
            Text(
              'Velocity 24 jam: ${result.velocity['reportsLast24h'] ?? 'tidak tersedia'}',
            ),
            Text(
              'Keyakinan komunitas: ${result.confidence['score'] ?? 'tidak tersedia'}',
            ),
            for (final s in result.signals.take(10))
              Text(
                '• ${text(s['explanation'], text(s['code']))}${s['weight'] is num ? ' (${s['weight']})' : ''}',
              ),
            for (final entry in sources.entries) ...[
              const SizedBox(height: 8),
              Text(
                entry.key,
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              for (final value in entry.value.take(8)) SelectableText(value),
            ],
            if (text(result.json['dataFreshness']).isNotEmpty)
              Text('Tanggal data: ${result.json['dataFreshness']}'),
            const SizedBox(height: 8),
            const Text(
              'Jangan transfer atau berikan OTP. Jika sudah transfer, segera hubungi bank Anda lewat kanal resmi dan simpan bukti.',
            ),
            TextButton.icon(
              icon: const Icon(Icons.share_outlined),
              label: const Text('Bagikan kartu (WhatsApp, dll.)'),
              onPressed: () async {
                try {
                  await const MethodChannel(
                    'id.selidiki.selidiki/native',
                  ).invokeMethod<void>(
                    'share',
                    'SELIDIKI • ${result.title}\nPeriksa kanal resmi sebelum transfer atau memberikan OTP.\nhttps://selidiki.id/check',
                  );
                } on PlatformException {
                  if (context.mounted)
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Tidak dapat membuka menu berbagi.'),
                      ),
                    );
                } on MissingPluginException {
                  if (context.mounted)
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text(
                          'Menu berbagi hanya tersedia di Android.',
                        ),
                      ),
                    );
                }
              },
            ),
          ],
        ),
      ),
    );
  }
}
