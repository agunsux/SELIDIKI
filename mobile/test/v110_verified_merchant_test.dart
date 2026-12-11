// ignore_for_file: deprecated_member_use
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:selidiki/features/check_result_card.dart';
import 'package:selidiki/models/mobile_models.dart';

const merchant = {
  'slug': 'warung-uji',
  'business_name': 'Warung Uji',
  'verified_at': '2026-12-11T04:15:00Z',
  'profile_url': 'https://untrusted.invalid/toko/warung-uji',
};

void main() {
  test('legacy result, malformed slug and high risk never yield badge', () {
    expect(CheckResult({}).verifiedMerchant, isNull);
    expect(
      CheckResult({
        'verified_merchant': {...merchant, 'slug': '../pricing'},
      }).verifiedMerchant,
      isNull,
    );
    for (final status in ['confirmed_illegal', 'high_risk', 'impersonation']) {
      expect(
        CheckResult({'verified_merchant': merchant, 'status': status})
            .verifiedMerchant,
        isNull,
      );
    }
    expect(
      CheckResult({
        'verified_merchant': merchant,
        'risk': {'level': 'CRITICAL'},
      }).verifiedMerchant,
      isNull,
    );
    expect(
      CheckResult({
        'verified_merchant': merchant,
        'merchant_status': 'UNDER_REVIEW',
      }).verifiedMerchant,
      isNull,
    );
    expect(
      CheckResult({'verified_merchant': merchant}).verifiedMerchant!.profile
          .toString(),
      'https://selidiki.id/toko/warung-uji',
    );
  });

  testWidgets('verified merchant renders factual card and profile CTA only', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: CheckResultCard(
              result: CheckResult({'verified_merchant': merchant}),
            ),
          ),
        ),
      ),
    );
    expect(find.text('Penjual Terverifikasi SELIDIKI'), findsOneWidget);
    expect(find.text('Warung Uji'), findsOneWidget);
    expect(find.text('Lihat Profil Verifikasi'), findsOneWidget);
    expect(
      find.textContaining('Belum ada laporan aktif tercatat'),
      findsOneWidget,
    );
    expect(
      find.textContaining(
        RegExp(r'donasi|checkout|bayar|upgrade', caseSensitive: false),
      ),
      findsNothing,
    );
  });

  test('mobile source has no donation or checkout links', () {
    final banned = RegExp(
      r'saweria|trakteer|checkout|dukung.server|selidiki_support_url|/pricing|/verify\b',
      caseSensitive: false,
    );
    for (final file in Directory(
      'lib',
    ).listSync(recursive: true).whereType<File>()) {
      expect(
        banned.hasMatch(file.readAsStringSync()),
        isFalse,
        reason: file.path,
      );
    }
  });
}
