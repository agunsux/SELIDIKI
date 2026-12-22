import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:selidiki/core/api/v1_client.dart';
import 'package:selidiki/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('Meja cek: respons HP, retry non-JSON dan validasi bank', (
    t,
  ) async {
    SharedPreferences.setMockInitialValues({onboardingKey: true});
    FlutterSecureStorage.setMockInitialValues({});
    var searches = 0;
    final dio = Dio()
      ..interceptors.add(
        InterceptorsWrapper(
          onRequest: (o, h) {
            final response = o.path.endsWith('/search/universal')
                ? (++searches == 1 ? 'not JSON' : '{"status":"unreported"}')
                : '{}';
            h.resolve(
              Response<String>(
                requestOptions: o,
                statusCode: 200,
                data: response,
              ),
            );
          },
        ),
      );
    final api = V1Client(baseUrl: 'https://example.test', dio: dio);
    addTearDown(api.close);
    await t.pumpWidget(
      ProviderScope(
        overrides: [v1ClientProvider.overrideWithValue(api)],
        child: const SelidikiApp(),
      ),
    );
    await t.pumpAndSettle();
    Future<void> tap(String label) async {
      final f = find.text(label);
      if (f.evaluate().isEmpty) {
        await t.scrollUntilVisible(
          f,
          label == 'Rekening' ? -160 : 160,
          scrollable: find.byType(Scrollable).first,
        );
      }
      await Scrollable.ensureVisible(t.element(f), alignment: 0.45);
      await t.pumpAndSettle();
      await t.tap(f);
      await t.pumpAndSettle();
    }

    await t.enterText(find.byType(TextField).first, '081200000000');
    await tap('Periksa sekarang');
    await tap('Coba Lagi');
    expect(
      find.text('Belum Ada Informasi Cukup — Tetap Waspada'),
      findsOneWidget,
    );
    await tap('Rekening');
    await tap('Periksa sekarang');
    expect(find.text('Pilih nama bank terlebih dahulu'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
  });

  test(
    'cek rekening memakai kode bank dan menerima kontrak tanpa status',
    () async {
      final bankDio = Dio()
        ..interceptors.add(
          InterceptorsWrapper(
            onRequest: (o, h) {
              expect(o.data['bankCode'], 'BCA');
              h.resolve(
                Response<String>(
                  requestOptions: o,
                  statusCode: 200,
                  data: '{"risk":{"label":"BELUM_ADA_LAPORAN"}}',
                ),
              );
            },
          ),
        );
      final bankClient = V1Client(
        baseUrl: 'https://example.test',
        dio: bankDio,
      );
      addTearDown(bankClient.close);
      expect(
        (await bankClient.bankLookup('BCA', '0000000000'))['risk']['label'],
        'BELUM_ADA_LAPORAN',
      );
    },
  );
}
