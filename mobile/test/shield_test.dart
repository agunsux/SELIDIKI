import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:selidiki/core/services/shield_bridge_service.dart';
import 'package:selidiki/features/check_result_card.dart';
import 'package:selidiki/features/onboarding_cards.dart';
import 'package:selidiki/features/shield_center.dart';
import 'package:selidiki/models/mobile_models.dart';

void main() {
  testWidgets(
    'Nanti Saja pada Prominent Disclosure tidak membuka akses sistem',
    (t) async {
      final calls = <String>[];
      final m = t.binding.defaultBinaryMessenger;
      m.setMockMethodCallHandler(ShieldBridgeService.channel, (c) async {
        calls.add(c.method);
        return c.method == 'status' ? {} : true;
      });
      addTearDown(
        () => m.setMockMethodCallHandler(ShieldBridgeService.channel, null),
      );
      await t.pumpWidget(const MaterialApp(home: ShieldCenterScreen()));
      await t.pumpAndSettle();
      await t.tap(find.byType(SwitchListTile));
      await t.pumpAndSettle();
      expect(find.textContaining('HANYA di dalam HP'), findsOneWidget);
      expect(find.text('Saya Mengerti, Lanjutkan'), findsOneWidget);
      await t.tap(find.text('Nanti Saja'));
      await t.pumpAndSettle();
      await t.scrollUntilVisible(
        find.textContaining('Xiaomi/Oppo/Vivo/Samsung'),
        200,
      );
      expect(find.textContaining('Xiaomi/Oppo/Vivo/Samsung'), findsOneWidget);
      expect(find.textContaining('Android 15+'), findsOneWidget);
      expect(calls, ['status']);
    },
  );

  testWidgets('Smart Clipboard tampil, menunggu ketukan, dan bisa diabaikan', (
    t,
  ) async {
    final m = t.binding.defaultBinaryMessenger;
    String? checked;
    m.setMockMethodCallHandler(
      SystemChannels.platform,
      (c) async =>
          c.method == 'Clipboard.getData' ? {'text': '081234567890'} : null,
    );
    addTearDown(
      () => m.setMockMethodCallHandler(SystemChannels.platform, null),
    );
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(body: SmartClipboardBanner(onCheck: (v) => checked = v)),
      ),
    );
    await t.pumpAndSettle();
    expect(find.text('Cek yang baru disalin?'), findsOneWidget);
    expect(checked, isNull);
    await t.tap(find.byTooltip('Abaikan'));
    await t.pumpAndSettle();
    expect(find.text('Cek yang baru disalin?'), findsNothing);
    expect(checked, isNull);

    await t.pumpWidget(const SizedBox());
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(body: SmartClipboardBanner(onCheck: (v) => checked = v)),
      ),
    );
    await t.pumpAndSettle();
    await t.tap(find.text('Cek yang baru disalin?'));
    expect(checked, '081234567890');
  });

  testWidgets('Onboarding 2 kartu dapat dilanjutkan dan dilewati 1 ketukan', (
    t,
  ) async {
    var doneCount = 0;
    var shieldCount = 0;
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: OnboardingCards(
            onDone: () => doneCount++,
            onOpenShield: () => shieldCount++,
          ),
        ),
      ),
    );
    expect(find.textContaining('Bagikan → SELIDIKI'), findsOneWidget);
    await t.tap(find.text('Lanjut'));
    await t.pumpAndSettle();
    expect(find.text('Perisai Notifikasi (Opsional)'), findsOneWidget);
    expect(find.textContaining('Android 15+'), findsOneWidget);
    await t.tap(find.text('Atur Perisai'));
    expect(shieldCount, 1);
    await t.tap(find.text('Lewati'));
    expect(doneCount, 1);
  });

  testWidgets('Kartu hasil menonjolkan keputusan, alasan, sumber, dan saran', (
    t,
  ) async {
    final result = CheckResult({
      'status': 'high_risk',
      'risk': {'score': 85, 'level': 'HIGH'},
      'signals': [
        {'code': 'OTP_REQUEST', 'explanation': 'Pesan meminta kode OTP mendesak'},
      ],
      'sourceAttribution': [
        {'sourceType': 'community', 'label': 'Laporan Komunitas'},
      ],
      'dataFreshness': '2026-12-20',
    });
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(child: CheckResultCard(result: result)),
        ),
      ),
    );
    expect(find.text('RISIKO TINGGI'), findsOneWidget);
    expect(find.textContaining('Pesan meminta kode OTP mendesak'), findsOneWidget);
    expect(find.text('Saran Langkah Berikutnya'), findsOneWidget);
    expect(find.textContaining('Laporan Komunitas'), findsOneWidget);
    expect(find.textContaining('2026-12-20'), findsOneWidget);
    expect(find.textContaining('Dijamin Aman'), findsNothing);
  });

  test(
    'Jalur notifikasi tidak mengimpor klien jaringan atau mencatat teks',
    () {
      for (final name in [
        'SelidikiNotificationShieldService',
        'LocalScamShieldEngine',
        'ShieldAlerts',
      ]) {
        final source = File(
          'android/app/src/main/kotlin/id/selidiki/selidiki/$name.kt',
        ).readAsStringSync();
        expect(
          source,
          isNot(
            matches(
              RegExp(
                r'(?i:okhttp|retrofit|HttpURLConnection|java\.net\.(?!URI\b)|android\.util\.Log|openConnection\()',
              ),
            ),
          ),
        );
      }
    },
  );

  test(
    'Tidak ada referensi Call Screening, Quick Tile, atau tautan pembayaran eksternal',
    () {
      final bannedFeatures = RegExp(
        r'SelidikiCallScreeningService|BIND_SCREENING_SERVICE|ROLE_CALL_SCREENING|shield_call_enabled|SelidikiQuickTileService|BIND_QUICK_SETTINGS_TILE|https?://[^\s]*(saweria|trakteer|qris|checkout)',
        caseSensitive: false,
      );
      for (final dir in ['lib', 'android/app/src']) {
        for (final f in Directory(dir)
            .listSync(recursive: true)
            .whereType<File>()
            .where((f) => RegExp(r'\.(dart|kt|xml)$').hasMatch(f.path))) {
          expect(
            bannedFeatures.hasMatch(f.readAsStringSync()),
            isFalse,
            reason: f.path,
          );
        }
      }
    },
  );
}
