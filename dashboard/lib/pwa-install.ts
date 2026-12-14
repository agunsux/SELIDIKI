export const PWA_DISMISS_KEY = 'selidiki_pwa_dismissed_at';
export const PWA_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const RECENT_HISTORY_KEY = 'selidiki_recent_checks_v1';
export const MAX_RECENT_HISTORY = 5;

export type QuickCheckMode = 'auto' | 'rekening' | 'phone' | 'url';

export function isPwaDismissed(value: string | null, now = Date.now()) {
  if (!value || !/^\d+$/.test(value)) return false;
  const timestamp = Number(value);
  return timestamp > 0 && now >= timestamp && now - timestamp < PWA_COOLDOWN_MS;
}

export function isIosSafari(userAgent: string, platform: string, touchPoints: number) {
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && touchPoints > 1);
  return ios && /Version\/.*Safari\//i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
}

export function isStandaloneDisplay(matchStandalone: boolean, navigatorStandalone?: boolean) {
  return Boolean(matchStandalone || navigatorStandalone === true);
}

export function sanitizeShareText(raw: string, maxLen = 1000): string {
  return String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function normalizeAccountDigits(raw: string): string {
  return String(raw || '').replace(/[^\d]/g, '').slice(0, 20);
}

export function normalizeIndonesianPhone(raw: string): {
  cleaned: string;
  canonical: string | null;
  display: string;
  valid: boolean;
  hint: string;
} {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { cleaned: '', canonical: null, display: '', valid: false, hint: 'Masukkan nomor HP Indonesia (08… atau +628…).' };
  }
  const stripped = trimmed.replace(/[\s\-\.\(\)]/g, '');
  if (!/^\+?\d+$/.test(stripped)) {
    return { cleaned: stripped, canonical: null, display: trimmed, valid: false, hint: 'Hanya angka, spasi, tanda hubung, atau awalan +62 yang diizinkan.' };
  }
  let national = '';
  if (stripped.startsWith('+62')) national = stripped.slice(3);
  else if (stripped.startsWith('62')) national = stripped.slice(2);
  else if (stripped.startsWith('0')) national = stripped.slice(1);
  else {
    return { cleaned: stripped, canonical: null, display: trimmed, valid: false, hint: 'Nomor Indonesia harus diawali 08…, 62…, atau +62…' };
  }

  if (!national || national.startsWith('0')) {
    return { cleaned: stripped, canonical: null, display: trimmed, valid: false, hint: 'Format prefiks nomor tidak valid (hindari +620… atau 00…).' };
  }
  const isMobile = national.startsWith('8');
  const isLandline = /^[2-79]/.test(national);
  if (isMobile && national.length >= 8 && national.length <= 13) {
    const canonical = `+62${national}`;
    const display = `0${national.slice(0, 3)}-${national.slice(3, 7)}${national.length > 7 ? `-${national.slice(7)}` : ''}`;
    return { cleaned: `0${national}`, canonical, display, valid: true, hint: `Format HP Indonesia valid (${canonical})` };
  }
  if (isLandline && national.length >= 7 && national.length <= 11) {
    const canonical = `+62${national}`;
    return { cleaned: `0${national}`, canonical, display: `0${national}`, valid: true, hint: `Format telepon Indonesia valid (${canonical})` };
  }
  return {
    cleaned: stripped,
    canonical: null,
    display: trimmed,
    valid: false,
    hint: isMobile ? 'Nomor HP Indonesia umumnya 10–13 digit (contoh: 0812-3456-7890).' : 'Panjang nomor telepon Indonesia tidak valid.',
  };
}

const KNOWN_BANK_PREFIX = /^(?:bank\s+)?(BCA|BRI|BNI|MANDIRI|BSI|BTN|CIMB|PERMATA|SEABANK|JAGO|NEO|NEOBANK|BLU|DANAMON|OCBC|PANIN|MEGA|DANA|OVO|GOPAY|SHOPEEPAY|LINKAJA|ISAKU)\b[\s:\-]*(\d[\d\s\-\.]{4,22}\d)$/i;
const URL_ONLY_PATTERN = /^(?:https?:\/\/|hxxps?:\/\/|www\.)[^\s]+$/i;
const BARE_DOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/[^\s]*)?$/i;

export type ParsedCheckParams = {
  mode: QuickCheckMode;
  combinedQuery: string;
  bankCode?: string;
  accountNumber?: string;
  phoneNumber?: string;
  fromShareTarget: boolean;
  autoRunSafe: boolean;
};

export function parseCheckUrlParams(params: {
  mode?: string | null;
  q?: string | null;
  title?: string | null;
  text?: string | null;
  url?: string | null;
}): ParsedCheckParams {
  const rawMode = String(params.mode || '').trim().toLowerCase();
  const explicitMode: QuickCheckMode | null =
    rawMode === 'rekening' || rawMode === 'bank'
      ? 'rekening'
      : rawMode === 'phone' || rawMode === 'hp' || rawMode === 'tel'
        ? 'phone'
        : rawMode === 'url' || rawMode === 'link' || rawMode === 'chat'
          ? 'url'
          : rawMode === 'auto'
            ? 'auto'
            : null;

  const title = sanitizeShareText(params.title || '', 200);
  const text = sanitizeShareText(params.text || '', 2000);
  const sharedUrl = sanitizeShareText(params.url || '', 1000);
  const q = sanitizeShareText(params.q || '', 1000);

  const fromShareTarget = Boolean(title || text || sharedUrl);
  const parts: string[] = [];
  if (q) parts.push(q);
  if (sharedUrl && !parts.some((p) => p.includes(sharedUrl))) parts.push(sharedUrl);
  if (text && !parts.some((p) => p.includes(text))) parts.push(text);
  if (title && !parts.some((p) => p.includes(title))) parts.push(title);

  // Deduplicate if shared text already contains the shared URL
  const combinedQuery = sanitizeShareText(parts.join(' '), 2500);

  if (!combinedQuery) {
    return {
      mode: explicitMode || 'auto',
      combinedQuery: '',
      fromShareTarget,
      autoRunSafe: false,
    };
  }

  // Detect bank + account format (e.g. "BCA 1234567890")
  const bankMatch = combinedQuery.match(KNOWN_BANK_PREFIX);
  if (bankMatch) {
    const bankCode = bankMatch[1].toUpperCase() === 'NEOBANK' ? 'NEO' : bankMatch[1].toUpperCase();
    const accountNumber = normalizeAccountDigits(bankMatch[2]);
    return {
      mode: explicitMode || 'rekening',
      combinedQuery,
      bankCode,
      accountNumber,
      fromShareTarget,
      autoRunSafe: false,
    };
  }

  // Detect standalone Indonesian phone number
  const phoneCheck = normalizeIndonesianPhone(combinedQuery);
  if (phoneCheck.valid) {
    return {
      mode: explicitMode || 'phone',
      combinedQuery,
      phoneNumber: phoneCheck.cleaned,
      fromShareTarget,
      autoRunSafe: false,
    };
  }

  // Detect URL or domain
  if (URL_ONLY_PATTERN.test(combinedQuery) || (BARE_DOMAIN_PATTERN.test(combinedQuery) && combinedQuery.includes('.'))) {
    return {
      mode: explicitMode || 'url',
      combinedQuery,
      fromShareTarget,
      autoRunSafe: false,
    };
  }

  // Extract embedded phone or URL if shared text has a single clean indicator
  if (explicitMode === 'phone') {
    const embeddedPhone = combinedQuery.match(/(?:\+62|62|0)8[\d\s\-]{7,15}/);
    if (embeddedPhone) {
      const parsed = normalizeIndonesianPhone(embeddedPhone[0]);
      if (parsed.valid) {
        return { mode: 'phone', combinedQuery, phoneNumber: parsed.cleaned, fromShareTarget, autoRunSafe: false };
      }
    }
  }
  if (explicitMode === 'rekening') {
    const embeddedDigits = combinedQuery.match(/\b\d[\d\s\-]{5,22}\d\b/);
    if (embeddedDigits) {
      return {
        mode: 'rekening',
        combinedQuery,
        accountNumber: normalizeAccountDigits(embeddedDigits[0]),
        fromShareTarget,
        autoRunSafe: false,
      };
    }
  }

  return {
    mode: explicitMode || (fromShareTarget ? 'url' : 'auto'),
    combinedQuery,
    fromShareTarget,
    autoRunSafe: false,
  };
}

export type MaskedHistoryItem = {
  id: string;
  mode: QuickCheckMode;
  maskedDisplay: string;
  bankCode?: string;
  riskLabel: string;
  riskScore: number;
  checkedAt: string;
};

export function maskDisplayForStorage(input: {
  detectedType: string;
  maskedDisplay: string;
  bankCode?: string | null;
}): string | null {
  const type = String(input.detectedType || '').toUpperCase();
  const display = sanitizeShareText(input.maskedDisplay || '', 120);
  if (!display) return null;

  if (type === 'PHONE') {
    // Convert +62812****6789 -> 0812••••6789 or keep strictly masked digits only
    const digits = display.replace(/[^\d]/g, '');
    if (display.includes('****') || display.includes('••••')) {
      return display.replace(/\*{3,}/g, '••••').replace(/^\+62/, '0');
    }
    if (digits.length >= 8) {
      const local = digits.startsWith('62') ? `0${digits.slice(2)}` : digits;
      return `${local.slice(0, 4)}••••${local.slice(-3)}`;
    }
    return null;
  }

  if (type === 'BANK_ACCOUNT') {
    const bank = (input.bankCode || display.split(/\s+/)[0] || 'BANK').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    const tail = display.replace(/[^\d]/g, '').slice(-4);
    if (!tail) return null;
    return `${bank} ••••${tail}`;
  }

  if (type === 'URL_DOMAIN') {
    const hostOnly = display.replace(/^https?:\/\//i, '').split('/')[0];
    if (!hostOnly || hostOnly.length < 4) return null;
    const parts = hostOnly.split('.');
    if (parts.length >= 2 && parts[0].length > 4) {
      return `${parts[0].slice(0, 4)}•••.${parts.slice(1).join('.')}`;
    }
    return `${hostOnly.slice(0, 3)}•••${hostOnly.slice(-4)}`;
  }

  if (type === 'ILLEGAL_ENTITY') {
    return display.length > 40 ? `${display.slice(0, 37)}…` : display;
  }

  // Never persist raw chat message content to localStorage (UU PDP privacy-first).
  return null;
}

export function loadMaskedHistory(rawJson: string | null): MaskedHistoryItem[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is MaskedHistoryItem =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.maskedDisplay === 'string' &&
          typeof item.riskLabel === 'string' &&
          typeof item.riskScore === 'number'
      )
      .slice(0, MAX_RECENT_HISTORY);
  } catch {
    return [];
  }
}

export function appendMaskedHistory(
  existing: MaskedHistoryItem[],
  entry: Omit<MaskedHistoryItem, 'id' | 'checkedAt'>,
  nowIso = new Date().toISOString()
): MaskedHistoryItem[] {
  const deduped = existing.filter(
    (item) => !(item.maskedDisplay === entry.maskedDisplay && item.mode === entry.mode)
  );
  const next: MaskedHistoryItem = {
    ...entry,
    id: `${entry.mode}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    checkedAt: nowIso,
  };
  return [next, ...deduped].slice(0, MAX_RECENT_HISTORY);
}
