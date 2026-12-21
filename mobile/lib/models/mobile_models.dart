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
        verifiedAt == null) {
      return null;
    }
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
        json['merchant_status'] == 'UNDER_REVIEW') {
      return null;
    }
    return VerifiedMerchant.parse(json['verified_merchant']);
  }

  String get accountName => text(
    object(json['account_validation'])['masked_name'],
    text(object(json['account_validation'])['masked_account_holder_name']),
  );

  bool get isHighRiskLevel {
    final score = risk['score'];
    return verdict == Verdict.illegal ||
        verdict == Verdict.impersonation ||
        ['HIGH', 'CRITICAL', 'RISIKO_TINGGI']
            .any((level) => risk['level'] == level || risk['label'] == level) ||
        (score is num && score >= 70);
  }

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

  String get decisionBadge => switch (verdict) {
    Verdict.legal => 'TERCATAT DI DIREKTORI RESMI',
    Verdict.illegal || Verdict.impersonation => 'RISIKO TINGGI',
    Verdict.highRisk => isHighRiskLevel ? 'RISIKO TINGGI' : 'PERLU HATI-HATI',
    Verdict.unreported ||
    Verdict.unknown => 'BELUM ADA INFORMASI CUKUP',
  };

  String get title => switch (verdict) {
    Verdict.legal =>
      verified.json['category'] == 'bank_id'
          ? 'Tercantum sebagai peserta BI-FAST'
          : 'Tercantum dalam direktori resmi OJK',
    Verdict.illegal => 'Risiko Tinggi — Cocok dengan penindakan regulator',
    Verdict.impersonation => 'Risiko Tinggi — Indikasi kloning merek',
    Verdict.highRisk =>
      isHighRiskLevel
          ? 'Risiko Tinggi — Terdapat indikasi risiko'
          : 'Perlu Hati-Hati — Terdapat indikasi risiko',
    Verdict.unreported ||
    Verdict.unknown => 'Belum Ada Informasi Cukup — Tetap Waspada',
  };

  List<String> get concreteReasons {
    final out = <String>[];
    void addUnique(String raw) {
      final cleaned = raw.trim();
      if (cleaned.isNotEmpty && !out.contains(cleaned)) out.add(cleaned);
    }

    addUnique(warning);
    if (verdict != Verdict.unreported && verdict != Verdict.unknown) {
      addUnique(text(risk['displayMessage']));
    }
    for (final s in signals.take(8)) {
      final exp = text(s['explanation'], text(s['code']));
      addUnique(exp);
    }
    if (out.isEmpty) {
      switch (verdict) {
        case Verdict.legal:
          addUnique(
            'Nama atau kode tercatat pada snapshot direktori resmi regulator.',
          );
        case Verdict.illegal:
          addUnique(
            'Ditemukan kecocokan dengan rilis penindakan resmi regulator.',
          );
        case Verdict.impersonation:
          addUnique('Terindikasi menyerupai merek atau kanal resmi.');
        case Verdict.highRisk:
          addUnique('Terdapat sinyal risiko yang perlu diperiksa ulang.');
        case Verdict.unreported:
        case Verdict.unknown:
          addUnique(
            'Belum ada laporan atau data cukup yang tercatat saat ini.',
          );
      }
    }
    return out;
  }

  String get nextStepAdvice => switch (verdict) {
    Verdict.illegal || Verdict.impersonation =>
      'Jangan transfer, memasang file .apk, atau membagikan OTP/PIN/CVV. Hubungi bank atau pihak resmi lewat aplikasi atau nomor resmi yang Anda cari sendiri.',
    Verdict.highRisk =>
      'Tunda transaksi dan jangan bagikan OTP/PIN/CVV. Pastikan keaslian pengirim melalui kanal resmi sebelum membuka tautan atau bertindak.',
    Verdict.legal =>
      'Pastikan domain, nomor kontak, dan nama aplikasi benar-benar cocok dengan data resmi. Waspadai akun tiruan yang mencatut nama resmi.',
    Verdict.unreported || Verdict.unknown =>
      'Tidak adanya laporan bukan jaminan bahwa entitas ini bebas risiko. Periksa ulang identitas pengirim lewat kanal resmi sebelum mengirim uang atau data pribadi.',
  };
}

String? parseSharedText(Object? raw) {
  if (raw is! String) return null;
  final value = raw.replaceAll('\u0000', '').trim();
  return value.isEmpty || value.length > 10000 ? null : value;
}
