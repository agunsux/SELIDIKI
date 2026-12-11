import 'v1_models.dart';

Json object(Object? value) => value is Json ? value : {};
List<Json> items(Object? value) =>
    value is List ? value.whereType<Json>().toList() : [];
String text(Object? value, [String fallback = '']) =>
    value is String && value.isNotEmpty ? value : fallback;
List<String> strings(Object? value) =>
    value is List ? value.whereType<String>().toList() : [];

class BootstrapMeta {
  BootstrapMeta(this.json);
  final Json json;
  String get dataset => text(json['dataset_version']);
  Json get counts => object(object(json['counts'])['regulatory_whitelist']);
}

class DirectoryEntry {
  DirectoryEntry(this.json);
  final Json json;
  String get name => text(json['name']);
  String get company => text(json['legal_entity_name']);
  String get bankCode => text(json['bank_code']);
  String get lookupBankCode => json['can_lookup'] == true
      ? text(json['lookup_code'])
      : json['can_lookup'] == false || bankCode.isEmpty
      ? ''
      : text(json['bank_abbreviation']).toUpperCase();
  List<String> get domains => strings(json['official_domains']);
  String get index => [
    name,
    company,
    bankCode,
    lookupBankCode,
    text(json['code']),
    text(json['bank_bic']),
    text(json['short_name']),
    text(json['bank_abbreviation']),
    ...strings(json['aliases']),
  ].join(' ').toLowerCase();
}

class PublicStats {
  PublicStats(this.json);
  final Json json;
  Object? total(String scope) =>
      object(object(json['by_scope'])[scope])['total'];
}

enum Verdict { legal, illegal, impersonation, highRisk, unreported, unknown }

class VerifiedMerchant {
  const VerifiedMerchant(this.slug, this.name, this.verifiedAt);
  final String slug;
  final String name;
  final DateTime verifiedAt;
  Uri get profile => Uri.https('selidiki.id', '/toko/$slug');

  static VerifiedMerchant? parse(Object? data) {
    final json = object(data);
    final slug = text(json['slug']);
    final name = text(json['business_name']).trim();
    final verifiedAt = DateTime.tryParse(text(json['verified_at']));
    if (slug.length > 100 ||
        !RegExp(r'^[a-z0-9]+(?:-[a-z0-9]+)*$').hasMatch(slug) ||
        name.isEmpty ||
        verifiedAt == null)
      return null;
    return VerifiedMerchant(slug, name, verifiedAt);
  }
}

class CheckResult {
  CheckResult(this.json);
  final Json json;
  Json get risk => object(json['risk']);
  Json get breakdown => object(risk['breakdown']);
  Json get velocity => object(json['velocity']);
  Json get confidence => object(json['confidence']);
  List<Json> get matches => items(json['matches']);
  List<Json> get signals => items(json['signals']);
  List<Json> get sources => items(json['sourceAttribution']);
  DirectoryEntry get verified =>
      DirectoryEntry(object(json['verified_entity']));
  String get warning => text(object(json['impersonation'])['warning']);
  VerifiedMerchant? get verifiedMerchant {
    if ([
          Verdict.illegal,
          Verdict.impersonation,
          Verdict.highRisk,
        ].contains(verdict) ||
        [
          'HIGH',
          'CRITICAL',
          'RISIKO_TINGGI',
        ].any((level) => risk['level'] == level || risk['label'] == level) ||
        [
          'impersonation',
          'under_review',
          'high',
          'critical',
        ].contains(text(json['status']).toLowerCase()) ||
        json['impersonation'] != null ||
        json['merchant_status'] == 'UNDER_REVIEW')
      return null;
    return VerifiedMerchant.parse(json['verified_merchant']);
  }

  String get accountName => text(
    object(json['account_validation'])['masked_name'],
    text(object(json['account_validation'])['masked_account_holder_name']),
  );
  Verdict get verdict {
    if (warning.isNotEmpty ||
        signals.any((s) => s['code'] == 'BRAND_IMPERSONATION')) {
      return Verdict.impersonation;
    }
    return switch (json['status']) {
      'verified_legal' => Verdict.legal,
      'confirmed_illegal' => Verdict.illegal,
      'high_risk' => Verdict.highRisk,
      'unreported' => Verdict.unreported,
      _ => switch (risk['label']) {
        'BELUM_ADA_LAPORAN' => Verdict.unreported,
        'RISIKO_TINGGI' ||
        'INDIKASI_RISIKO' ||
        'PERLU_DIWASPADAI' => Verdict.highRisk,
        _ => Verdict.unknown,
      },
    };
  }

  String get title => switch (verdict) {
    Verdict.legal =>
      verified.json['category'] == 'bank_id'
          ? 'Tercantum sebagai peserta BI-FAST'
          : 'Tercantum dalam direktori resmi OJK',
    Verdict.illegal => 'Cocok dengan rilis penindakan regulator',
    Verdict.impersonation => 'Peringatan: indikasi kloning merek',
    Verdict.highRisk => 'Terdapat indikasi risiko',
    Verdict.unreported => 'Belum ada laporan tercatat — tetap waspada',
    Verdict.unknown => 'Status tidak dapat ditentukan',
  };
}

String? parseSharedText(Object? raw) {
  if (raw is! String) return null;
  final value = raw.replaceAll('\u0000', '').trim();
  return value.isEmpty || value.length > 10000 ? null : value;
}
