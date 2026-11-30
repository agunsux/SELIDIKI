typedef Json = Map<String, dynamic>;

Json jsonObject(Object? value) {
  if (value is Json) return value;
  throw const FormatException('Expected JSON object');
}

enum EntityType {
  phone('PHONE', 'Nomor HP'),
  bankAccount('BANK_ACCOUNT', 'Rekening / dompet digital');

  const EntityType(this.wire, this.label);
  final String wire;
  final String label;
  static EntityType parse(Object? value) => values.firstWhere(
    (type) => type.wire == value,
    orElse: () => throw const FormatException('Invalid entity type'),
  );
}

enum Severity {
  minimal('BELUM_ADA_LAPORAN', 'Belum ada laporan'),
  elevated('PERLU_DIWASPADAI', 'Perlu diwaspadai'),
  high('INDIKASI_RISIKO', 'Indikasi risiko'),
  critical('RISIKO_TINGGI', 'Risiko tinggi');

  const Severity(this.wire, this.label);
  final String wire;
  final String label;
  static Severity parse(Object? value) => values.firstWhere(
    (severity) => severity.wire == value,
    orElse: () => throw const FormatException('Invalid risk label'),
  );
}

enum ReportCategory {
  marketplace('marketplace_scam', 'Penipuan marketplace'),
  investment('fake_investment', 'Investasi palsu'),
  loan('illegal_loan', 'Pinjaman ilegal'),
  phishing('phishing', 'Phishing'),
  fakeCs('fake_cs', 'Layanan pelanggan palsu'),
  malware('apk_malware', 'APK mencurigakan'),
  romance('romance_scam', 'Penipuan asmara'),
  social('social_engineering', 'Rekayasa sosial'),
  deposit('dp_scam', 'Penipuan uang muka'),
  cod('cod_scam', 'Penipuan COD'),
  other('other', 'Lainnya');

  const ReportCategory(this.wire, this.label);
  final String wire;
  final String label;
  static ReportCategory parse(Object? value) => values.firstWhere(
    (category) => category.wire == value,
    orElse: () => throw const FormatException('Invalid report category'),
  );
}

class ScanInput {
  const ScanInput({required this.text, this.source = 'chat'});
  final String text;
  final String source;
  factory ScanInput.fromJson(Json json) => ScanInput(
    text: json['text'] as String, source: json['source'] as String? ?? 'chat',
  );
  Json toJson() => {'text': text, 'source': source};
}

class EntityInput {
  const EntityInput({required this.type, required this.value, this.bankCode});
  final EntityType type;
  final String value;
  final String? bankCode;
  factory EntityInput.fromJson(Json json) => EntityInput(
    type: EntityType.parse(json['type']), value: json['value'] as String,
    bankCode: json['bankCode'] as String?,
  );
  Json toJson() => {
    'type': type.wire, 'value': value, if (bankCode != null) 'bankCode': bankCode,
  };
}

class ReportInput {
  const ReportInput({required this.entity, required this.category,
    this.description, this.province, this.evidenceRef, this.evidenceMetadata});
  final EntityInput entity;
  final ReportCategory category;
  final String? description, province, evidenceRef;
  final Json? evidenceMetadata;
  factory ReportInput.fromJson(Json json) => ReportInput(
    entity: EntityInput.fromJson(json), category: ReportCategory.parse(json['category']),
    description: json['description'] as String?, province: json['province'] as String?,
    evidenceRef: json['evidenceRef'] as String?, evidenceMetadata: json['evidenceMetadata'] as Json?,
  );
  Json toJson() => {
    ...entity.toJson(), 'category': category.wire,
    if (description != null) 'description': description,
    if (province != null) 'province': province,
    if (evidenceRef != null) 'evidenceRef': evidenceRef,
    if (evidenceMetadata != null) 'evidenceMetadata': evidenceMetadata,
  };
}

class RiskBreakdown {
  RiskBreakdown.fromJson(Json json)
    : base = json['base'] as num, content = json['content'] as num,
      reports = json['reports'] as num, velocity = json['velocity'] as num;
  final num base, content, reports, velocity;
}

class Risk {
  Risk.fromJson(Json json)
    : riskScore = json['score'] as num, severity = Severity.parse(json['label']),
      displayMessage = json['displayMessage'] as String,
      breakdown = RiskBreakdown.fromJson(jsonObject(json['breakdown'])) {
    if (!riskScore.isFinite || riskScore < 0 || riskScore > 100) {
      throw const FormatException('Invalid risk score');
    }
  }
  final num riskScore;
  final Severity severity;
  final String displayMessage;
  final RiskBreakdown breakdown;
}

class MaskedEntity {
  MaskedEntity.fromJson(Json json)
    : type = EntityType.parse(json['type']), bankCode = json['bankCode'] as String?,
      maskedDisplay = json['maskedDisplay'] as String;
  final EntityType type;
  final String? bankCode;
  final String maskedDisplay;
}

class CheckedEntity extends MaskedEntity {
  CheckedEntity.fromJson(Json json)
    : accountHolderName = json['accountHolderName'] as String?,
      nameValidated = json['nameValidated'] as bool, super.fromJson(json);
  final String? accountHolderName;
  final bool nameValidated;
}

class ExtractedEntity extends MaskedEntity {
  ExtractedEntity.fromJson(Json json)
    : lookupHash = json['lookupHash'] as String, knownRiskScore = json['knownRiskScore'] as num,
      knownRiskLabel = Severity.parse(json['knownRiskLabel']), super.fromJson(json);
  final String lookupHash;
  final num knownRiskScore;
  final Severity knownRiskLabel;
}

class RiskSignal {
  RiskSignal.fromJson(Json json)
    : code = json['code'] as String, category = json['category'] as String,
      weight = json['weight'] as num, matchedSnippet = json['matchedSnippet'] as String,
      explanation = json['explanation'] as String;
  final String code, category, matchedSnippet, explanation;
  final num weight;
}

class RiskActions {
  RiskActions.fromJson(Json json)
    : canReport = json['canReport'] as bool, disputeUrl = json['disputeUrl'] as String;
  final bool canReport;
  final String disputeUrl;
}

class ScanResult {
  ScanResult.fromJson(Json json)
    : queryId = json['queryId'] as String, source = json['source'] as String,
      risk = Risk.fromJson(jsonObject(json['risk'])),
      signals = List.unmodifiable((json['signals'] as List).map((v) => RiskSignal.fromJson(jsonObject(v)))),
      extractedEntities = List.unmodifiable((json['extractedEntities'] as List).map((v) => ExtractedEntity.fromJson(jsonObject(v)))),
      dataFreshness = DateTime.parse(json['dataFreshness'] as String),
      actions = RiskActions.fromJson(jsonObject(json['actions']));
  final String queryId, source;
  final Risk risk;
  final List<RiskSignal> signals;
  final List<ExtractedEntity> extractedEntities;
  final DateTime dataFreshness;
  final RiskActions actions;
}

class Velocity {
  Velocity.fromJson(Json json)
    : reportsLast1h = json['reportsLast1h'] as int, reportsLast24h = json['reportsLast24h'] as int,
      score = json['score'] as int, level = json['level'] as String,
      trend = json['trend'] as String, isAnomalous = json['isAnomalous'] as bool;
  final int reportsLast1h, reportsLast24h, score;
  final String level, trend;
  final bool isAnomalous;
}

class CommunityConfidence {
  CommunityConfidence.fromJson(Json json)
    : score = json['score'] as num, level = json['level'] as String,
      factors = ConfidenceFactors.fromJson(jsonObject(json['factors']));
  final num score;
  final String level;
  final ConfidenceFactors factors;
}

class ConfidenceFactors {
  ConfidenceFactors.fromJson(Json json)
    : approvedReports = json['approvedReports'] as int,
      uniqueReporters = json['uniqueReporters'] as int,
      uniqueProvinces = json['uniqueProvinces'] as int,
      botPenaltyApplied = json['botPenaltyApplied'] as bool;
  final int approvedReports, uniqueReporters, uniqueProvinces;
  final bool botPenaltyApplied;
}

class EntityCheckResult {
  EntityCheckResult.fromJson(Json json)
    : queryId = json['queryId'] as String,
      entity = CheckedEntity.fromJson(jsonObject(json['entity'])),
      risk = Risk.fromJson(jsonObject(json['risk'])),
      velocity = Velocity.fromJson(jsonObject(json['velocity'])),
      communityConfidence = CommunityConfidence.fromJson(jsonObject(json['confidence'])),
      disputeStatus = json['disputeStatus'] as String,
      dataFreshness = DateTime.parse(json['dataFreshness'] as String),
      actions = RiskActions.fromJson(jsonObject(json['actions']));
  final String queryId, disputeStatus;
  final CheckedEntity entity;
  final Risk risk;
  final Velocity velocity;
  final CommunityConfidence communityConfidence;
  final DateTime dataFreshness;
  final RiskActions actions;
}

class ReportReceipt {
  ReportReceipt.fromJson(Json json)
    : reportId = json['reportId'] as int, trackingId = json['trackingId'] as String,
      entityId = json['entityId'] as String, status = json['status'] as String,
      category = ReportCategory.parse(json['category']),
      entity = MaskedEntity.fromJson(jsonObject(json['entity'])),
      submittedAt = DateTime.parse(json['submittedAt'] as String) {
    if (status != 'PENDING') throw const FormatException('Invalid receipt status');
  }
  final int reportId;
  final String trackingId, entityId, status;
  final ReportCategory category;
  final MaskedEntity entity;
  final DateTime submittedAt;
}

class HealthStatus {
  HealthStatus.fromJson(Json json)
    : status = json['status'] as String, db = json['db'] as String,
      version = json['version'] as String,
      bankValidationEnabled = json['bankValidationEnabled'] as bool,
      timestamp = DateTime.parse(json['timestamp'] as String) {
    if (status != 'ok' || db != 'wal_ok') throw const FormatException('Invalid health response');
  }
  final String status, db, version;
  final bool bankValidationEnabled;
  final DateTime timestamp;
}