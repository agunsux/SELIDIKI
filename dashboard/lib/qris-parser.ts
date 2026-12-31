// Pure TypeScript EMVCo QRIS TLV Parser & CRC-16/CCITT-FALSE Verifier (100% client-side, Rp 0)

export type QrisTlvEntry = {
  tag: string;
  length: number;
  value: string;
};

export type QrisParsed = {
  payloadFormat: string | null;
  initiationMethod: '11' | '12' | string | null;
  qrisType: 'STATIS' | 'DINAMIS' | 'TIDAK_DIKETAHUI';
  nmid: string | null;
  merchantAccountGui: string | null;
  merchantId: string | null;
  merchantCategoryCode: string | null;
  currencyCode: string | null;
  currencyLabel: string | null;
  amount: string | null;
  countryCode: string | null;
  merchantName: string | null;
  merchantCity: string | null;
  postalCode: string | null;
  crcTagValue: string | null;
  crcComputed: string | null;
  crcValid: boolean;
  warnings: string[];
  rawLength: number;
};

export type QrInspectionResult =
  | { kind: 'qris'; raw: string; qris: QrisParsed }
  | { kind: 'url'; raw: string; url: string }
  | { kind: 'text'; raw: string };

/**
 * CRC-16/CCITT-FALSE (polynomial 0x1021, init 0xFFFF, no reflection, xorOut 0x0000).
 * Per EMVCo Merchant-Presented QR Code Specification (Tag 63).
 */
export function computeCrc16CcittFalse(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i) & 0xff;
    crc ^= code << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function parseEmvTlv(payload: string): { entries: QrisTlvEntry[]; valid: boolean } {
  const entries: QrisTlvEntry[] = [];
  let cursor = 0;

  while (cursor < payload.length) {
    if (cursor + 4 > payload.length) {
      return { entries, valid: false };
    }
    const tag = payload.slice(cursor, cursor + 2);
    const lenStr = payload.slice(cursor + 2, cursor + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) {
      return { entries, valid: false };
    }
    const length = Number.parseInt(lenStr, 10);
    const valueStart = cursor + 4;
    const valueEnd = valueStart + length;
    if (valueEnd > payload.length) {
      return { entries, valid: false };
    }
    const value = payload.slice(valueStart, valueEnd);
    entries.push({ tag, length, value });
    cursor = valueEnd;
  }

  return { entries, valid: entries.length > 0 };
}

function extractMerchantAccountInfo(entries: QrisTlvEntry[]): {
  gui: string | null;
  nmid: string | null;
  merchantId: string | null;
} {
  let gui: string | null = null;
  let nmid: string | null = null;
  let merchantId: string | null = null;

  for (const entry of entries) {
    const tagNum = Number.parseInt(entry.tag, 10);
    if (tagNum < 26 || tagNum > 51) continue;
    const sub = parseEmvTlv(entry.value);
    if (!sub.valid) continue;

    const subMap = new Map(sub.entries.map((e) => [e.tag, e.value]));
    const subGui = subMap.get('00') || null;
    const sub01 = subMap.get('01') || null;
    const sub02 = subMap.get('02') || null;

    if (!gui && subGui) gui = subGui;
    // Tag 51 (ID.CO.QRIS.WWW) carries the canonical NMID in subtag 02
    if (tagNum === 51 && sub02) {
      nmid = sub02;
    } else if (!nmid && sub02 && /^ID/i.test(sub02)) {
      nmid = sub02;
    }
    if (!merchantId && sub01) {
      merchantId = sub01;
    }
    if (!merchantId && sub02 && tagNum !== 51) {
      merchantId = sub02;
    }
  }

  return { gui, nmid, merchantId };
}

export function isLikelyQrisPayload(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 20) return false;
  if (!trimmed.startsWith('000201')) return false;
  const { entries, valid } = parseEmvTlv(trimmed);
  if (!valid) return false;
  const tags = new Set(entries.map((e) => e.tag));
  return tags.has('53') || tags.has('58') || tags.has('59') || tags.has('63');
}

export function parseQrisPayload(raw: string): QrisParsed | null {
  const trimmed = raw.trim();
  if (!isLikelyQrisPayload(trimmed)) return null;

  const { entries, valid } = parseEmvTlv(trimmed);
  const warnings: string[] = [];
  if (!valid) {
    warnings.push('Struktur TLV QRIS tidak utuh atau terpotong.');
  }

  const map = new Map(entries.map((e) => [e.tag, e.value]));
  const payloadFormat = map.get('00') || null;
  const initiationMethod = map.get('01') || null;
  const qrisType: QrisParsed['qrisType'] =
    initiationMethod === '11'
      ? 'STATIS'
      : initiationMethod === '12'
        ? 'DINAMIS'
        : 'TIDAK_DIKETAHUI';

  const merchantInfo = extractMerchantAccountInfo(entries);
  const currencyCode = map.get('53') || null;
  const currencyLabel = currencyCode === '360' ? 'IDR (Rupiah)' : currencyCode ? `ISO ${currencyCode}` : null;
  const countryCode = map.get('58') || null;

  const crcIndex = trimmed.lastIndexOf('6304');
  let crcTagValue: string | null = map.get('63') || null;
  let crcComputed: string | null = null;
  let crcValid = false;

  if (crcIndex >= 0 && crcIndex + 8 === trimmed.length) {
    crcTagValue = trimmed.slice(crcIndex + 4).toUpperCase();
    const bodyWithHeader = trimmed.slice(0, crcIndex + 4);
    crcComputed = computeCrc16CcittFalse(bodyWithHeader);
    crcValid = crcTagValue === crcComputed;
  } else if (crcIndex >= 0) {
    crcTagValue = map.get('63')?.toUpperCase() || null;
    crcComputed = computeCrc16CcittFalse(trimmed.slice(0, crcIndex + 4));
    crcValid = false;
  }

  if (!crcValid) {
    warnings.push(
      'Checksum CRC-16 tidak cocok atau hilang — kode QRIS berpotensi rusak atau telah dimodifikasi. Jangan lanjutkan pembayaran sebelum diverifikasi.'
    );
  }
  if (countryCode && countryCode.toUpperCase() !== 'ID') {
    warnings.push(`Kode negara QRIS bukan Indonesia (${countryCode}). Pastikan tujuan pembayaran sudah benar.`);
  }
  if (currencyCode && currencyCode !== '360') {
    warnings.push(`Mata uang transaksi bukan IDR/Rupiah (kode ${currencyCode}).`);
  }

  return {
    payloadFormat,
    initiationMethod,
    qrisType,
    nmid: merchantInfo.nmid,
    merchantAccountGui: merchantInfo.gui,
    merchantId: merchantInfo.merchantId,
    merchantCategoryCode: map.get('52') || null,
    currencyCode,
    currencyLabel,
    amount: map.get('54') || null,
    countryCode,
    merchantName: map.get('59') || null,
    merchantCity: map.get('60') || null,
    postalCode: map.get('61') || null,
    crcTagValue,
    crcComputed,
    crcValid,
    warnings,
    rawLength: trimmed.length,
  };
}

const URL_PATTERN = /^(?:https?:\/\/|hxxps?:\/\/)[^\s]+$/i;
const BARE_DOMAIN_PATTERN =
  /^(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/[^\s]*)?$/i;

export function inspectQrPayload(raw: string): QrInspectionResult {
  const trimmed = String(raw || '').trim();
  const qris = parseQrisPayload(trimmed);
  if (qris) {
    return { kind: 'qris', raw: trimmed, qris };
  }
  if (URL_PATTERN.test(trimmed)) {
    return { kind: 'url', raw: trimmed, url: trimmed.replace(/^hxxp/i, 'http') };
  }
  if (!/\s/.test(trimmed) && trimmed.length <= 2048 && BARE_DOMAIN_PATTERN.test(trimmed) && trimmed.includes('.')) {
    return { kind: 'url', raw: trimmed, url: `https://${trimmed}` };
  }
  return { kind: 'text', raw: trimmed };
}

export function formatQrisAmount(rawAmount: string | null): string | null {
  if (!rawAmount) return null;
  const numeric = Number(rawAmount);
  if (!Number.isFinite(numeric) || numeric <= 0) return rawAmount;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: numeric % 1 === 0 ? 0 : 2,
  }).format(numeric);
}
