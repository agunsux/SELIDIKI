import 'dart:convert';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:selidiki/core/api/v1_client.dart';
import 'package:selidiki/core/storage/mobile_store.dart';
import 'package:selidiki/features/check_result_card.dart';
import 'package:selidiki/main.dart';
import 'package:selidiki/models/mobile_models.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final sample = {
    'name': 'Bank Contoh',
    'slug': 'bank-contoh',
    'bank_code': '014',
    'bank_abbreviation': 'BCA',
    'official_domains': ['example.test'],
  };
  final meta = {
    'dataset_version': 'snapshot',
    'counts': {
      'regulatory_whitelist': {
        'pindar_ojk': 94,
        'crypto_ojk': 28,
        'bank_id': 104,
      },
    },
  };

  test(
    'models read live nesting and distinguish lookup code from transfer code',
    () {
      expect(BootstrapMeta(meta).counts['crypto_ojk'], 28);
      final entry = DirectoryEntry(sample);
      expect(entry.index, contains('bca'));
      expect(entry.bankCode, '014');
      expect(entry.lookupBankCode, 'BCA');
      expect(
        PublicStats({
          'by_scope': {
            'indonesia_local': {'total': 332},
          },
        }).total('indonesia_local'),
        332,
      );
    },
  );

  test('shared text preserves chat and rejects invalid or oversized data', () {
    expect(
      parseSharedText('  Cek ini\nhttps://example.test  '),
      'Cek ini\nhttps://example.test',
    );
    expect(parseSharedText(' \u0000 '), isNull);
    expect(parseSharedText('x' * 10001), isNull);
    expect(parseSharedText([]), isNull);
  });

  test('cached directory survives a failed refresh and history never keeps raw chat', () async {
    SharedPreferences.setMockInitialValues({});
    final store = MobileStore(await SharedPreferences.getInstance());
    final dio = Dio();
    final api = V1Client(baseUrl: 'https://example.test', dio: dio);
    addTearDown(api.close);
    var online = true;
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (o, h) {
          h.resolve(
            Response<String>(
              requestOptions: o,
              statusCode: online ? 200 : 503,
              data: jsonEncode(
                o.path.endsWith('bootstrap-meta')
                    ? meta
                    : {
                        'total': 1,
                        'items': [sample],
                      },
              ),
            ),
          );
        },
      ),
    );
    final then = DateTime.utc(2026, 12, 7);
    expect(
      (await store.refresh(api, now: then))!.entries('pindar_ojk').single.name,
      'Bank Contoh',
    );
    online = false;
    expect(
      (await store.refresh(
        api,
        now: then.add(const Duration(days: 2)),
      ))!.syncedAt,
      then,
    );
    await store.remember(
      CheckResult({
        'status': 'unreported',
        'detectedType': 'MESSAGE',
        'queryDisplay': 'Sensitive chat',
      }),
    );
    expect(store.history().single.values, isNot(contains('Sensitive chat')));
    await store.clearHistory();
    expect(store.history(), isEmpty);
  });

  test('sessions are extracted from the named cookie; guest requests never receive Bearer', () async {
    final token = 'a' * 43;
    final dio = Dio();
    final api = V1Client(
      baseUrl: 'https://example.test',
      dio: dio,
      token: () => token,
    );
    addTearDown(api.close);
    expect(
      V1Client.sessionFromCookies(['unrelated=$token', 'selidiki_session=bad']),
      isNull,
    );
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (o, h) {
          expect(o.followRedirects, false);
          expect(
            o.headers['Authorization'],
            o.path.endsWith('/me') ? 'Bearer $token' : null,
          );
          h.resolve(
            Response<String>(
              requestOptions: o,
              statusCode: 200,
              headers: Headers.fromMap({
                'set-cookie': ['selidiki_session=$token; Secure; HttpOnly'],
              }),
              data: jsonEncode({
                'user': {'email': 'fixture@example.test'},
                'status': 'unreported',
              }),
            ),
          );
        },
      ),
    );
    expect(
      (await api.signIn('fixture@example.test', 'not-a-real-password')).$1,
      token,
    );
    expect((await api.me())['email'], 'fixture@example.test');
    expect((await api.search('example.test'))['status'], 'unreported');
  });

  for (final (payload, verdict) in [
    ({'status': 'verified_legal', 'verified_entity': sample}, Verdict.legal),
    ({'status': 'confirmed_illegal'}, Verdict.illegal),
    (
      {
        'status': 'high_risk',
        'impersonation': {'warning': 'Contoh peringatan'},
      },
      Verdict.impersonation,
    ),
    ({'status': 'unreported'}, Verdict.unreported),
  ]) {
    testWidgets(
      'result card presents ${verdict.name} and never claims safety',
      (tester) async {
        final result = CheckResult(payload);
        expect(result.verdict, verdict);
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: CheckResultCard(result: result),
              ),
            ),
          ),
        );
        expect(find.text(result.title), findsOneWidget);
        expect(find.textContaining('Transparansi skor'), findsOneWidget);
        expect(find.textContaining('Dijamin Aman'), findsNothing);
      },
    );
  }

  testWidgets('guest can open the check desk without credentials', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final dio = Dio();
    final api = V1Client(baseUrl: 'https://example.test', dio: dio);
    addTearDown(api.close);
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (o, h) => h.resolve(
          Response<String>(
            requestOptions: o,
            statusCode: 200,
            data: jsonEncode(
              o.path.endsWith('bootstrap-meta')
                  ? meta
                  : {'total': 0, 'items': []},
            ),
          ),
        ),
      ),
    );
    await tester.pumpWidget(
      ProviderScope(
        overrides: [v1ClientProvider.overrideWithValue(api)],
        child: const SelidikiApp(),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('Cek sebagai tamu'), findsOneWidget);
    expect(find.text('Direktori'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
