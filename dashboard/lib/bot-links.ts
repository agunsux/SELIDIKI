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
  return `https://wa.me/${normalized}?text=${encodeURIComponent('Halo SELIDIKI, saya mau cek pesan/rekening mencurigakan')}`;
}

export function getBotLinks() {
  // Access at runtime: Next inlines direct NEXT_PUBLIC_* property references at build time.
  const numberWhatsapp = buildWhatsAppUrlFromNumber(Reflect.get(process.env, 'NEXT_PUBLIC_WA_BOT_NUMBER'));
  return {
    telegramUrl: sanitizeExternalUrl(process.env.SELIDIKI_TELEGRAM_BOT_URL, ['t.me', 'telegram.me']),
    whatsappUrl: numberWhatsapp,
  };
}
