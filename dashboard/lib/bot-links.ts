import 'server-only';

function sanitizeExternalUrl(raw: string | undefined, allowedHosts: readonly string[]) {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return undefined;
    const host = parsed.hostname.toLowerCase();
    if (!allowedHosts.includes(host)) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function buildWhatsAppUrlFromNumber(rawNumber: string | undefined) {
  const digitsOnly = String(rawNumber || '').replace(/\D/g, '');
  if (digitsOnly.length < 8 || digitsOnly.length > 15) return undefined;
  const normalized = digitsOnly.startsWith('0')
    ? `62${digitsOnly.slice(1)}`
    : digitsOnly;
  if (!/^[1-9]\d{7,14}$/.test(normalized)) return undefined;
  return `https://wa.me/${normalized}?text=${encodeURIComponent('Halo SELIDIKI, saya ingin cek nomor/rekening/chat')}`;
}

export function getBotLinks() {
  const explicitWhatsapp = sanitizeExternalUrl(process.env.SELIDIKI_WHATSAPP_BOT_URL, ['wa.me', 'api.whatsapp.com']);
  const numberWhatsapp = buildWhatsAppUrlFromNumber(process.env.NEXT_PUBLIC_WA_BOT_NUMBER);
  return {
    telegramUrl: sanitizeExternalUrl(process.env.SELIDIKI_TELEGRAM_BOT_URL, ['t.me', 'telegram.me']),
    whatsappUrl: explicitWhatsapp || numberWhatsapp,
  };
}
