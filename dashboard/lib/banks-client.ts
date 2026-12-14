export type BankOption = {
  code: string;
  label: string;
  fullName: string;
  type: string;
  popular?: boolean;
  aliases: string[];
};

// Popular Indonesian banks & e-wallet VA options pinned first for 1-tap selection.
export const POPULAR_BANK_OPTIONS: BankOption[] = [
  { code: 'BCA', label: 'BCA', fullName: 'Bank Central Asia (014)', type: 'Bank Umum', popular: true, aliases: ['014', 'CENAIDJA', 'Bank Central Asia'] },
  { code: 'BRI', label: 'BRI', fullName: 'Bank Rakyat Indonesia (002)', type: 'Bank Umum', popular: true, aliases: ['002', 'BRINIDJA', 'BRImo'] },
  { code: 'MANDIRI', label: 'Mandiri', fullName: 'Bank Mandiri (008)', type: 'Bank Umum', popular: true, aliases: ['008', 'BMRIIDJA', 'Livin'] },
  { code: 'BNI', label: 'BNI', fullName: 'Bank Negara Indonesia (009)', type: 'Bank Umum', popular: true, aliases: ['009', 'BNINIDJA', 'wondr'] },
  { code: 'BSI', label: 'BSI', fullName: 'Bank Syariah Indonesia (451)', type: 'Syariah', popular: true, aliases: ['451', 'BSMDIDJA'] },
  { code: 'SEABANK', label: 'SeaBank', fullName: 'Bank SeaBank Indonesia (535)', type: 'Bank Digital', popular: true, aliases: ['535', 'SSPIIDJA'] },
  { code: 'JAGO', label: 'Jago', fullName: 'Bank Jago (542)', type: 'Bank Digital', popular: true, aliases: ['542', 'JAGBIDJA', 'Bank Jago'] },
  { code: 'CIMB', label: 'CIMB Niaga', fullName: 'Bank CIMB Niaga (022)', type: 'Bank Umum', popular: true, aliases: ['022', 'BNIAIDJA', 'OCTO'] },
  { code: 'DANAMON', label: 'Danamon', fullName: 'Bank Danamon Indonesia (011)', type: 'Bank Umum', popular: true, aliases: ['011', 'BDINIDJA'] },
  { code: 'PERMATA', label: 'Permata', fullName: 'Bank Permata (013)', type: 'Bank Umum', popular: true, aliases: ['013', 'BBBAIDJA'] },
  { code: 'BTN', label: 'BTN', fullName: 'Bank Tabungan Negara (200)', type: 'Bank Umum', popular: true, aliases: ['200', 'BTANIDJA'] },
  { code: 'GOPAY', label: 'GoPay VA', fullName: 'GoPay / E-Wallet Virtual Account', type: 'E-Wallet', popular: true, aliases: ['Go-Pay', 'Gojek'] },
  { code: 'DANA', label: 'DANA VA', fullName: 'DANA / E-Wallet Virtual Account', type: 'E-Wallet', popular: true, aliases: ['Dompet DANA'] },
  { code: 'OVO', label: 'OVO VA', fullName: 'OVO / E-Wallet Virtual Account', type: 'E-Wallet', popular: true, aliases: ['OVO Cash'] },
  { code: 'SHOPEEPAY', label: 'ShopeePay VA', fullName: 'ShopeePay / E-Wallet Virtual Account', type: 'E-Wallet', popular: true, aliases: ['SPay'] },
  { code: 'LINKAJA', label: 'LinkAja VA', fullName: 'LinkAja / E-Wallet Virtual Account', type: 'E-Wallet', popular: true, aliases: ['Link Aja'] },
];

type RawBankRecord = {
  name?: string;
  legal_entity_name?: string;
  bank_code?: string | null;
  bank_abbreviation?: string | null;
  bank_bic?: string | null;
  lookup_code?: string | null;
  short_name?: string | null;
  entity_type?: string | null;
  aliases?: string[];
};

let cachedDirectory: BankOption[] | null = null;
let inflightPromise: Promise<BankOption[]> | null = null;

function mergeBanks(apiItems: RawBankRecord[]): BankOption[] {
  const byCode = new Map<string, BankOption>();
  for (const pop of POPULAR_BANK_OPTIONS) {
    byCode.set(pop.code, { ...pop, aliases: [...pop.aliases] });
  }

  const others: BankOption[] = [];
  for (const item of apiItems) {
    const code = String(item.lookup_code || item.bank_abbreviation || item.bank_bic || '').trim().toUpperCase();
    if (!code) continue;
    const label = String(item.short_name || item.bank_abbreviation || item.name || code).trim();
    const fullName = item.bank_code
      ? `${item.name || label} (${item.bank_code})`
      : String(item.name || label).trim();
    const extraAliases = [
      item.bank_code || '',
      item.bank_bic || '',
      item.legal_entity_name || '',
      item.name || '',
      ...(Array.isArray(item.aliases) ? item.aliases : []),
    ].filter(Boolean);

    const existing = byCode.get(code);
    if (existing) {
      existing.aliases = [...new Set([...existing.aliases, ...extraAliases])];
      continue;
    }
    const option: BankOption = {
      code,
      label,
      fullName,
      type: String(item.entity_type || 'Bank').trim(),
      popular: false,
      aliases: [...new Set(extraAliases)],
    };
    byCode.set(code, option);
    others.push(option);
  }

  others.sort((a, b) => a.label.localeCompare(b.label, 'id'));
  return [...POPULAR_BANK_OPTIONS.map((p) => byCode.get(p.code)!), ...others];
}

export async function loadBankDirectory(): Promise<BankOption[]> {
  if (cachedDirectory) return cachedDirectory;
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    // Prefer `/api/v1/public/banks` (cached offline via Service Worker SWR in production),
    // with automatic fallback to Next.js BFF `/api/selidiki/public/banks`.
    for (const endpoint of ['/api/v1/public/banks', '/api/selidiki/public/banks']) {
      try {
        const res = await fetch(endpoint, { headers: { Accept: 'application/json' } });
        if (!res.ok) continue;
        const data = (await res.json()) as { items?: RawBankRecord[] };
        if (Array.isArray(data.items) && data.items.length > 0) {
          cachedDirectory = mergeBanks(data.items);
          return cachedDirectory;
        }
      } catch {
        // Try next endpoint or fallback
      }
    }
    return POPULAR_BANK_OPTIONS;
  })().finally(() => {
    inflightPromise = null;
  });

  return inflightPromise;
}

export function filterBanks(options: BankOption[], query: string): BankOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((opt) => {
    const haystack = [opt.code, opt.label, opt.fullName, opt.type, ...opt.aliases].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}
