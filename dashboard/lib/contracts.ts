export type EntityType = 'PHONE' | 'BANK_ACCOUNT';
export type EntityInput = { type: EntityType; value: string; bankCode?: string };
export type RiskLabel = 'BELUM_ADA_LAPORAN' | 'PERLU_DIWASPADAI' | 'INDIKASI_RISIKO' | 'RISIKO_TINGGI';
export type Risk = { score: number; label: RiskLabel; displayMessage: string; breakdown: Record<'base' | 'content' | 'reports' | 'velocity', number> };
export type DisputeStatus = 'NONE' | 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED_CLEARED';
export type CheckResult = {
  entity: { type: EntityType; bankCode: string | null; maskedDisplay: string; accountHolderName: string | null; nameValidated: boolean };
  risk: Risk;
  velocity: { reportsLast1h: number; reportsLast24h: number; level: string; trend: string; isAnomalous: boolean };
  confidence: { level: string; score: number; factors: { uniqueReporters: number; uniqueProvinces: number; botPenaltyApplied: boolean } };
  disputeStatus: DisputeStatus;
};
export type Extracted = { type: EntityType; bankCode: string | null; maskedDisplay: string; knownRiskScore: number };
export type Analysis = { risk: Risk; signals: { code: string; weight: number; explanation: string }[]; extractedEntities: Extracted[] };
export type Merchant = {
  slug: string; name: string; category: string; city: string | null; verified: boolean; status: string; risk: Pick<Risk, 'score' | 'label'>;
  officialChannels: { phoneMasked: string | null; bankCode: string | null; accountMasked: string | null };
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
  privacyNotice: string;
};
export type WaitlistResult = {
  created: boolean;
  status: 'REGISTERED' | 'ALREADY_REGISTERED';
  planInterest: string;
  monetizationEnabled: boolean;
  message: string;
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