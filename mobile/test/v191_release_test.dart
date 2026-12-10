import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:selidiki/core/api/v1_client.dart';
import 'package:selidiki/core/storage/mobile_store.dart';
import 'package:selidiki/features/delete_account.dart';
import 'package:selidiki/models/mobile_models.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets(
    'requires two steps; deletes using Bearer and wipes local session and history',
    (tester) async {
      const vault = FlutterSecureStorage();
      FlutterSecureStorage.setMockInitialValues({'session': 'fixture-session'});
      SharedPreferences.setMockInitialValues({
        'scan_history': '[{"type":"PHONE"}]',
      });
      final store = MobileStore(await SharedPreferences.getInstance());
      final token = await vault.read(key: 'session');
      var calls = 0;
      final dio = Dio()
        ..interceptors.add(
          InterceptorsWrapper(
            onRequest: (req, handler) {
              calls++;
              expect(req.method, 'DELETE');
              expect(req.path, endsWith('/api/v1/auth/account'));
              expect(req.headers['Authorization'], 'Bearer fixture-session');
              expect(req.data, {'password': 'fixture-password'});
              handler.resolve(
                Response(
                  requestOptions: req,
                  statusCode: 200,
                  data: '{"ok":true}',
                ),
              );
            },
          ),
        );
      final api = V1Client(
        baseUrl: 'https://api.example.test',
        token: () => token,
        dio: dio,
      );
      addTearDown(api.close);
      expect(store.history(), hasLength(1));
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () => confirmAccountDeletion(
                  context,
                  api: api,
                  clearLocalData: () async {
                    await vault.delete(key: 'session');
                    await store.clearHistory();
                  },
                ),
                child: const Text('Mulai'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Mulai'));
      await tester.pumpAndSettle();
      expect(calls, 0);
      await tester.tap(find.text('Lanjutkan'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'fixture-password');
      await tester.tap(find.text('Hapus sekarang'));
      await tester.pumpAndSettle();
      expect(calls, 1);
      expect(await vault.read(key: 'session'), isNull);
      expect(store.history(), isEmpty);
      expect(find.textContaining('Mode Tamu'), findsOneWidget);
    },
  );

  test('picker accepts all 104 snapshot BICs, including when transfer code is absent', () {
    final snapshot = jsonDecode(
      File('../backend/seeds/indonesia_banks.json').readAsStringSync(),
    ) as Map;
    final records = (snapshot['items'] as List)
        .cast<Map<String, dynamic>>()
        .map(
          (row) => DirectoryEntry({
            ...row,
            'can_lookup': true,
            'code': row['bank_code'] ?? row['bank_bic'],
            'lookup_code':
                row['bank_abbreviation']?.toUpperCase() ?? row['bank_bic'],
          }),
        )
        .toList();
    expect(records.map((row) => row.lookupBankCode).toSet(), hasLength(104));
    expect(
      records
          .where((row) => row.index.contains('abalidbs'))
          .single
          .lookupBankCode,
      'ABALIDBS',
    );
    expect(
      records.where((row) => row.index.contains('014')).single.lookupBankCode,
      'BCA',
    );
  });
}
