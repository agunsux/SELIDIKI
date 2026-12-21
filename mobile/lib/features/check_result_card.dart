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
    final (color, surface, icon) = switch (result.verdict) {
      Verdict.legal => (
        const Color(0xff176349),
        const Color(0xffe7f4ec),
        Icons.verified_outlined,
      ),
      Verdict.illegal || Verdict.impersonation => (
        const Color(0xff981f30),
        const Color(0xfffdecef),
        Icons.warning_amber_rounded,
      ),
      Verdict.highRisk => (
        result.isHighRiskLevel
            ? const Color(0xff981f30)
            : const Color(0xff8b4106),
        result.isHighRiskLevel
            ? const Color(0xfffdecef)
            : const Color(0xfffff4e5),
        Icons.gpp_maybe_outlined,
      ),
      _ => (
        const Color(0xff3e4752),
        const Color(0xfff1f3f5),
        Icons.info_outline,
      ),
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
      if (label.isNotEmpty) {
        sources
            .putIfAbsent(group, () => {})
            .add(reference.isEmpty ? label : '$label — $reference');
      }
    }
    final freshness = text(result.json['dataFreshness']);
    final updatedAt = text(
      result.json['updatedAt'],
      text(result.json['checkedAt']),
    );
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: surface,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: color.withValues(alpha: 0.35)),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(icon, color: color, size: 28),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          result.decisionBadge,
                          style: TextStyle(
                            color: color,
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 0.8,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          result.title,
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(
                                color: color,
                                fontWeight: FontWeight.bold,
                              ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            if (result.verdict == Verdict.legal) ...[
              Text(
                [
                  result.verified.name,
                  result.verified.company,
                ].where((v) => v.isNotEmpty).join(' · '),
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              Text(
                result.verified.domains.isEmpty
                    ? 'Domain resmi tidak tercatat pada snapshot.'
                    : 'Domain resmi: ${result.verified.domains.join(', ')}',
              ),
              const SizedBox(height: 6),
            ],
            if (text(result.json['merchant_notice']).isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(text(result.json['merchant_notice'])),
              ),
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
                            )) {
                              return;
                            }
                          } on PlatformException {
                            // The external browser may be unavailable.
                          }
                          if (context.mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Tidak dapat membuka profil verifikasi.',
                                ),
                              ),
                            );
                          }
                        },
                        child: const Text('Lihat Profil Verifikasi'),
                      ),
                    ],
                  ),
                ),
              ),
            if (result.accountName.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('Nama rekening (tersamar): ${result.accountName}'),
              ),
            if (object(result.json['entity'])['type'] == 'BANK_ACCOUNT' &&
                result.accountName.isEmpty)
              const Padding(
                padding: EdgeInsets.only(bottom: 4),
                child: Text(
                  'Pengecekan ini tidak memvalidasi nama pemilik rekening.',
                ),
              ),
            Text(
              'Alasan utama',
              style: Theme.of(context).textTheme.titleSmall?.copyWith(
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 4),
            for (final reason in result.concreteReasons.take(6))
              Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Text('• $reason'),
              ),
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xfff5f1e3),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: const Color(0xffd7cdb0)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.lightbulb_outline, size: 18),
                      SizedBox(width: 6),
                      Text(
                        'Saran Langkah Berikutnya',
                        style: TextStyle(fontWeight: FontWeight.bold),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(result.nextStepAdvice),
                ],
              ),
            ),
            if (sources.isNotEmpty ||
                freshness.isNotEmpty ||
                updatedAt.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                'Sumber data',
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.bold,
                ),
              ),
              for (final entry in sources.entries) ...[
                const SizedBox(height: 4),
                Text(
                  entry.key,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                for (final value in entry.value.take(8)) SelectableText(value),
              ],
              if (freshness.isNotEmpty) Text('Pembaruan data: $freshness'),
              if (freshness.isEmpty && updatedAt.isNotEmpty)
                Text('Pembaruan data: $updatedAt'),
            ],
            const Divider(height: 24),
            Text(
              'Transparansi skor · ${result.risk['score'] ?? '—'} / 100',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: 4),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                for (final e in breakdown.entries)
                  Chip(
                    visualDensity: VisualDensity.compact,
                    label: Text(
                      '${e.value}: ${result.breakdown[e.key] ?? '—'}',
                    ),
                  ),
              ],
            ),
            const Text(
              'Skor hanya sinyal bantu, bukan keputusan mutlak. Nilai akhir bisa memakai batas 0–100.',
              style: TextStyle(fontSize: 12),
            ),
            Text(
              'Velocity 24 jam: ${result.velocity['reportsLast24h'] ?? 'tidak tersedia'} · Keyakinan komunitas: ${result.confidence['score'] ?? 'tidak tersedia'}',
              style: const TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 8),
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
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Tidak dapat membuka menu berbagi.'),
                      ),
                    );
                  }
                } on MissingPluginException {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text(
                          'Menu berbagi hanya tersedia di Android.',
                        ),
                      ),
                    );
                  }
                }
              },
            ),
          ],
        ),
      ),
    );
  }
}
