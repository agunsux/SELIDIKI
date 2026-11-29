import type { EntityInput, Extracted } from './contracts';

// Stage B returns only masked display + hash. Reconcile against the submitted
// text in memory; never guess when two different values fit the same mask.
export function matchEntity(text: string, entity: Extracted): EntityInput | undefined {
  if (entity.type === 'PHONE') {
    const matches = [...text.matchAll(/(?<!\d)(?:\+62|62|0)8[\d\s\-.]{7,15}\d(?!\d)/g)].map(([candidate]) => {
      const digits = candidate.replace(/\D/g, '');
      return digits.startsWith('62') ? `+${digits}` : `+62${digits.slice(1)}`;
    });
    const values = [...new Set(matches.filter(value => `${value.slice(0,6)}****${value.slice(-4)}` === entity.maskedDisplay))];
    return values.length === 1 ? { type: 'PHONE', value: values[0] } : undefined;
  }
  const matches = [...text.matchAll(/\b(BCA|BRI|BNI|MANDIRI|BSI|BTN|CIMB|PERMATA|SEABANK|JAGO|NEO|BLU|DANAMON|OCBC|PANIN|MEGA|DANA|OVO|GOPAY|GO-PAY|SHOPEEPAY|SPAY|LINKAJA)\b[\s:\-\/#]*(?:no\.?\s*rek(?:ening)?|rek(?:ening)?|a\/n|nomor)?[\s:\-\/#]*(\d[\d\s\-]{5,22}\d)/gi)];
  const values = new Set<string>();
  for (const [, rawBank, rawNumber] of matches) {
    const code = rawBank.toUpperCase().replace('-', '').replace(/^SPAY$/, 'SHOPEEPAY');
    const value = rawNumber.replace(/\D/g,'');
    if (value.length <= 20 && code === entity.bankCode && `${code} ****${value.slice(-4)}` === entity.maskedDisplay) values.add(value);
  }
  return values.size === 1 ? { type: 'BANK_ACCOUNT', value: [...values][0], bankCode: entity.bankCode! } : undefined;
}