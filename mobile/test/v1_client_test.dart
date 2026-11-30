import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:selidiki/core/api/v1_client.dart';
import 'package:selidiki/models/v1_models.dart';

void main() {
  final fixtures = (jsonDecode(File('test/fixtures/v1_responses.json').readAsStringSync()) as List).map(jsonObject).toList();
  late Dio dio;
  late V1Client client;
  String? jwt;

  setUp(() {
    jwt = null;
    dio = Dio();
    client = V1Client(baseUrl: 'https://api.example.test', token: () => jwt, dio: dio);
  });
  tearDown(() => client.close());

  test('health sends no bearer; typed POSTs use the exact collection bodies', () async {
    var i = 0;
    jwt = 'synthetic-token';
    dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) {
      final fixture = fixtures[i++];
      expect(options.uri.toString(), 'https://api.example.test${fixture['path']}');
      expect(options.method, fixture['request'] == null ? 'GET' : 'POST');
      expect(options.data, fixture['request']);
      expect(options.followRedirects, isFalse);
      expect(options.headers['Authorization'], i == 1 ? null : 'Bearer synthetic-token');
      handler.resolve(Response<String>(requestOptions: options,
        statusCode: i == 5 ? 201 : 200, data: jsonEncode(fixture['response'])));
    }));
    expect((await client.health()).db, 'wal_ok');
    expect((await client.scan(ScanInput.fromJson(jsonObject(fixtures[1]['request'])))).risk.severity, Severity.critical);
    for (final fixture in fixtures.skip(2).take(2)) {
      final input = EntityInput.fromJson(jsonObject(fixture['request']));
      expect((await client.check(input)).entity.type, input.type);
    }
    expect((await client.report(ReportInput.fromJson(jsonObject(fixtures[4]['request'])))).status, 'PENDING');
    expect(i, fixtures.length);
  });

  for (final entry in {400: 'isian', 401: 'Token', 403: 'izin', 409: 'sudah tercatat', 429: 'permintaan'}.entries) {
    test('${entry.key} maps to a safe Indonesian message without a JWT', () async {
      dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) {
        expect(options.headers['Authorization'], isNull);
        handler.resolve(Response<String>(requestOptions: options, statusCode: entry.key, data: 'upstream body'));
      }));
      await expectLater(client.report(ReportInput.fromJson(jsonObject(fixtures[4]['request']))),
        throwsA(isA<ApiFailure>().having((e) => e.status, 'status', entry.key)
          .having((e) => e.message, 'message', contains(entry.value))));
    });
  }
}