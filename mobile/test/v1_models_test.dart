import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:selidiki/models/v1_models.dart';

void main() {
  final collection = jsonObject(jsonDecode(File('../docs/SELIDIKI_API_v1.postman_collection.json').readAsStringSync()));
  final folders = (collection['item'] as List).map(jsonObject);
  final entries = folders.singleWhere((folder) => folder['name'] == 'Mobile MVP examples')['item'] as List;
  final fixtures = jsonDecode(File('test/fixtures/v1_responses.json').readAsStringSync()) as List;

  test('captured requests exactly match the Postman collection', () {
    expect(fixtures.length, entries.length);
    for (var i = 0; i < entries.length; i++) {
      final request = jsonObject(jsonObject(entries[i])['request']);
      final fixture = jsonObject(fixtures[i]);
      expect(fixture['path'], (jsonObject(request['url'])['raw'] as String).replaceFirst('{{baseUrl}}', ''));
      expect(fixture['request'], request['body'] == null ? null : jsonDecode(jsonObject(request['body'])['raw'] as String));
    }
  });

  test('parses health and phishing/OTP result from actual v1 responses', () {
    final health = HealthStatus.fromJson(jsonObject(jsonObject(fixtures[0])['response']));
    expect(health.db, 'wal_ok');
    final fixture = jsonObject(fixtures[1]);
    final input = jsonObject(fixture['request']);
    expect(ScanInput.fromJson(input).toJson(), input);
    final response = jsonObject(fixture['response']);
    final scan = ScanResult.fromJson(response);
    expect(scan.risk.riskScore, jsonObject(response['risk'])['score']);
    expect(scan.risk.severity, Severity.critical);
    expect(scan.risk.breakdown.velocity, 0);
    expect(scan.signals.map((signal) => signal.code), containsAll(['PHISHING_LINK', 'OTP_PIN_REQUEST']));
    expect(scan.extractedEntities.single.maskedDisplay, contains('*'));
  });

  test('parses phone and bank; retains account zeros and reads velocity/confidence', () {
    for (final raw in fixtures.skip(2).take(2)) {
      final fixture = jsonObject(raw);
      final input = jsonObject(fixture['request']);
      final serialized = EntityInput.fromJson(input).toJson();
      expect(serialized, input);
      final response = jsonObject(fixture['response']);
      final result = EntityCheckResult.fromJson(response);
      expect(result.entity.type.wire, input['type']);
      expect(result.velocity.level, 'NORMAL');
      expect(result.communityConfidence.score, jsonObject(response['confidence'])['score']);
      if (result.entity.type == EntityType.bankAccount) {
        expect(serialized['value'], '0000000007');
        expect(result.entity.accountHolderName, isNull);
        expect(result.entity.nameValidated, isFalse);
      }
    }
  });

  test('report maps to PENDING receipt, not risk; rejects a different status', () {
    final fixture = jsonObject(fixtures[4]);
    final input = jsonObject(fixture['request']);
    expect(ReportInput.fromJson(input).toJson(), input);
    final response = jsonObject(fixture['response']);
    final receipt = ReportReceipt.fromJson(response);
    expect(receipt.status, 'PENDING');
    expect(receipt.reportId, greaterThan(0));
    expect(receipt.trackingId, isNotEmpty);
    expect(receipt.category, ReportCategory.phishing);
    expect(response, isNot(contains('risk')));
    expect(() => ReportReceipt.fromJson({...response, 'status': 'APPROVED'}), throwsFormatException);
  });
}