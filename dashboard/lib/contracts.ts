export type EntityType = 'PHONE' | 'BANK_ACCOUNT';
export type EntityInput = { type: EntityType; value: string; bankCode?: string };
export type RiskLabel = 'BELUM_ADA_LAPORAN' | 'PERLU_DIWASPADAI' | 'INDIKASI_RISIKO' | 'RISIKO_TINGGI';
export type Risk = { score: number; label: RiskLabel; displayMessage: string; breakdown: Record<'base' | 'content' | 'reports' | 'velocity', number> };
export type DisputeStatus = 'NONE' | 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED_CLEARED';
export type VerifiedMerchant = { slug: string; business_name: string; verified_at: string };
export type MerchantLookup = { verified_merchant?: VerifiedMerchant; merchant_notice?: string };
export type SupportConfig = { enabled: boolean; url: string | null; label: string };
export type CheckResult = MerchantLookup & {
  entity: {
    type: EntityType;
    bankCode: string | null;
    maskedDisplay: string;
    accountHolderName: string | null;
    nameValidated: boolean;
    source?: string;
    sourceLabel?: string;
  };
  risk: Risk;
  velocity: { reportsLast1h: number; reportsLast24h: number; level: string; trend: string; isAnomalous: boolean };
  confidence: { level: string; score: number; factors: { uniqueReporters: number; uniqueProvinces: number; botPenaltyApplied: boolean } };
  disputeStatus: DisputeStatus;
};
export type Extracted = { type: EntityType; bankCode: string | null; maskedDisplay: string; knownRiskScore: number };
export type SocialEngineeringTactic = {
  code: string;
  label: string;
  explanation: string;
};
export type OfficialEscalationLink = {
  id: string;
  label: string;
  url: string;
  description: string;
};
export type Analysis = {
  risk: Risk;
  signals: { code: string; weight: number; explanation: string }[];
  tactics?: SocialEngineeringTactic[];
  nextSteps?: string[];
  officialEscalationLinks?: OfficialEscalationLink[];
  extractedEntities: Extracted[];
};
export type AccountValidationResult = {
  status: string;
  configured: boolean;
  provider: string | null;
  accountHolderName: string | null;
  nameValidated: boolean;
  accountNameMatch: 'match' | 'partial' | 'mismatch' | null;
  cached: boolean;
  neutralNote: string;
};
export type VerifiedSellerPublic = {
  slug: string;
  businessName: string;
  category: string;
  categoryLabel: string;
  city: string | null;
  platformLinks: string[];
  maskedPhone: string;
  bankCode: string;
  maskedAccount: string;
  status: 'pending' | 'verified' | 'suspended' | 'revoked';
  verificationTier: 'pilot_basic' | 'verified_business';
  verificationLabel: string;
  verifiedAt: string | null;
  notesPublic: string | null;
  profileUrl: string;
  disclaimer: string;
};
export type PreTransferResult = {
  queryId: string;
  checkedAt: string;
  risk: Risk;
  bankAccount: {
    bankCode: string;
    maskedDisplay: string;
    riskScore: number;
    riskLabel: RiskLabel;
    velocity: CheckResult['velocity'];
    confidence: CheckResult['confidence'];
    disputeStatus: DisputeStatus;
  };
  phone: {
    maskedDisplay: string;
    riskScore: number;
    riskLabel: RiskLabel;
    velocity: CheckResult['velocity'];
    confidence: CheckResult['confidence'];
    disputeStatus: DisputeStatus;
  } | null;
  accountValidation: AccountValidationResult;
  verifiedSeller: {
    slug: string;
    businessName: string;
    category: string;
    categoryLabel: string;
    city: string | null;
    verificationTier: string;
    verifiedAt: string | null;
    maskedPhone: string;
    bankCode: string;
    maskedAccount: string;
    profileUrl: string;
  } | null;
  legacyMerchant: VerifiedMerchant | null;
  contextSignals: { code: string; weight: number; explanation: string }[];
  tactics: SocialEngineeringTactic[];
  nextSteps: string[];
  officialEscalationLinks: OfficialEscalationLink[];
  actions: { canReport: boolean; disputeUrl: string };
  disclaimer: string;
};
export type Merchant = {
  slug: string; name: string; category: string; city: string | null; verified: boolean; status: string; risk: Pick<Risk, 'score' | 'label'>;
  officialChannels: { phoneMasked: string | null; bankCode: string | null; bankName: string | null; accountMasked: string | null };
  verifiedAt: string | null; expiresAt: string | null; dataFreshness: string; activeReportCount: number; notice: string | null;
};
export type RadarSummary = {
  betaMode: boolean;
  monetizationEnabled: boolean;
  generatedAt: string;
  stats: {
    totalEntitiesTracked: number;
    approvedReportsTotal: number;
    pendingReportsTotal: number;
    lookupsLast7d: number;
    scansLast7d: number;
  };
  categoriesVerifiedOnly: boolean;
  topCategories: { category: string; count: number }[];
  topSignals: { signalType: string; count: number }[];
  topProvinces: { province: string; count: number }[];
  weeklyTrends?: {
    windowDays: number;
    since: string;
    totalReports: number;
    totalLookups: number;
    totalScans: number;
    totalActivity: number;
    hasLowVolume: boolean;
    byCategory: { category: string; count: number }[];
    byEntityType: { entityType: string; count: number }[];
    bySignal: { signalType: string; count: number }[];
    dailySeries: { date: string; reports: number; lookups: number; scans: number }[];
  };
  privacyNotice: string;
};
export type WaitlistResult = {
  created: boolean;
  status: 'REGISTERED' | 'ALREADY_REGISTERED';
  planInterest: string;
  monetizationEnabled: boolean;
  message: string;
};
export type PublicStatsSource = {
  source: string;
  label: string;
  source_type: string;
  scope?: 'indonesia_local' | 'global_threat_intel';
  count: number;
  last_synced_at: string | null;
  status: string;
};
export type PublicStatsCategory = {
  category: string;
  label: string;
  count: number;
  percentage: number;
};
export type PublicStats = {
  total_indicators: number;
  total_entities?: number;
  total_community_reports: number;
  by_type: {
    url_domain: number;
    illegal_entity: number;
    phone: number;
    bank_account: number;
    message_pattern: number;
  };
  by_source: PublicStatsSource[];
  by_scope?: {
    indonesia_local: {
      label: string;
      total: number;
      ojk_satgas_pasti: number;
      community: number;
      curated_seed: number;
      sources: PublicStatsSource[];
    };
    global_threat_intel: {
      label: string;
      total: number;
      sources: PublicStatsSource[];
    };
  };
  top_categories: PublicStatsCategory[];
  verified_whitelist?: {
    pindar_ojk?: number;
    crypto_ojk?: number;
    bank_id?: number;
    ewallet_bi?: number;
    sekuritas_ojk?: number;
  };
  whitelist_metadata?: {
    counts: Record<string, number>;
    snapshots: Record<string, string>;
    version: string;
  };
  last_updated_at: string | null;
};
export type UniversalSearchMatch = {
  id: string;
  type: string;
  display: string;
  category: string;
  categoryLabel: string;
  riskScore: number;
  source: string;
  sourceLabel: string;
  sourceType: string;
  sourceTypeLabel: string;
  externalRef: string | null;
  lastSeenAt: string | null;
  matchQuality?: string;
};
export type UrlShieldInfo = {
  isShortener: boolean;
  originalUrl: string | null;
  finalUrl: string | null;
  finalDomain: string | null;
  redirectHops: string[];
  ssrfBlocked: boolean;
  blockReason?: string | null;
  rdapStatus: string;
  rdapSource?: string | null;
  domainAgeDays: number | null;
  registeredAt: string | null;
  realtimeFlags: string[];
  advisoryNotice?: string | null;
  cacheHits?: Record<string, boolean>;
};
export type UniversalSearchResult = MerchantLookup & {
  status?: string;
  impersonation?: object;
  urlShield?: UrlShieldInfo;
  queryId: string;
  detectedType: 'PHONE' | 'BANK_ACCOUNT' | 'URL_DOMAIN' | 'ILLEGAL_ENTITY' | 'MESSAGE';
  matched: boolean;
  queryDisplay: string;
  entity: {
    type: string;
    bankCode: string | null;
    maskedDisplay: string;
    domain?: string;
    accountHolderName: string | null;
    nameValidated: boolean;
    source?: string;
    sourceLabel?: string;
  } | null;
  risk: Risk;
  matches: UniversalSearchMatch[];
  signals: { code: string; weight: number; explanation: string }[];
  tactics?: SocialEngineeringTactic[];
  nextSteps?: string[];
  officialEscalationLinks?: OfficialEscalationLink[];
  extractedEntities: Extracted[];
  sourceAttribution: { source: string; label: string; sourceType: string; externalRef?: string | null }[];
  disputeStatus?: DisputeStatus;
  dataFreshness: string;
};

export type ScamDirectoryItem = {
  id: string;
  entityType: 'bank_account' | 'phone' | 'url_domain' | 'illegal_entity' | string;
  maskedValue: string;
  bankCode: string | null;
  category: string;
  categoryLabel: string;
  reportsCount: number;
  velocity24h: number;
  linkedEntitiesCount: number;
  linkedEntityTypes: string[];
  source: string;
  statusLabel: string;
  riskScore: number;
  updatedAt: string;
  disputeUrl: string;
};

export type ScamDirectoryResponse = {
  total: number;
  limit: number;
  offset: number;
  type: string;
  queryMatchedByHash: boolean;
  countsByType: {
    all: number;
    bank_account: number;
    phone: number;
    url_domain: number;
    illegal_entity: number;
  };
  items: ScamDirectoryItem[];
  privacyNotice: string;
  disclaimer: string;
};

export const banks = [
  ['BCA','BCA'], ['BRI','BRI'], ['BNI','BNI'], ['MANDIRI','Mandiri'], ['BSI','BSI'], ['CIMB','CIMB Niaga'],
  ['PERMATA','Permata'], ['SEABANK','SeaBank'], ['JAGO','Bank Jago'], ['DANA','DANA'], ['OVO','OVO'],
  ['GOPAY','GoPay'], ['SHOPEEPAY','ShopeePay'], ['LINKAJA','LinkAja'],
] as const;
export const provinces = ['Aceh','Sumatera Utara','Sumatera Barat','Riau','Jambi','Sumatera Selatan','Bengkulu','Lampung',
  'Kepulauan Bangka Belitung','Kepulauan Riau','DKI Jakarta','Jawa Barat','Jawa Tengah','DI Yogyakarta','Jawa Timur','Banten',
  'Bali','Nusa Tenggara Barat','Nusa Tenggara Timur','Kalimantan Barat','Kalimantan Tengah','Kalimantan Selatan','Kalimantan Timur',
  'Kalimantan Utara','Sulawesi Utara','Sulawesi Tengah','Sulawesi Selatan','Sulawesi Tenggara','Gorontalo','Sulawesi Barat',
  'Maluku','Maluku Utara','Papua Barat','Papua Barat Daya','Papua','Papua Selatan','Papua Tengah','Papua Pegunungan'];
export const categories: Record<string, string> = {
  marketplace_scam: 'Transaksi pasar daring', fake_investment: 'Investasi mencurigakan', illegal_loan: 'Pinjaman tidak resmi',
  phishing: 'Tautan pengelabuan', fake_cs: 'Layanan pelanggan palsu', apk_malware: 'Lampiran APK mencurigakan',
  romance_scam: 'Manipulasi hubungan', social_engineering: 'Rekayasa sosial', dp_scam: 'Uang muka mencurigakan',
  cod_scam: 'Bayar di tempat (COD)', other: 'Lainnya',
};
export const riskNames: Record<RiskLabel, string> = {
  BELUM_ADA_LAPORAN: 'Belum ada laporan tercatat — tetap waspada', PERLU_DIWASPADAI: 'Perlu diwaspadai',
  INDIKASI_RISIKO: 'Indikasi risiko', RISIKO_TINGGI: 'Risiko tinggi',
};
export const disclaimer = 'Skor ini menunjukkan indikasi dari data yang tersedia, bukan bukti penipuan atau jaminan keamanan transaksi.';