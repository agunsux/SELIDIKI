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

export function getBotLinks() {
  return {
    telegramUrl: sanitizeExternalUrl(process.env.SELIDIKI_TELEGRAM_BOT_URL, ['t.me', 'telegram.me']),
    whatsappUrl: sanitizeExternalUrl(process.env.SELIDIKI_WHATSAPP_BOT_URL, ['wa.me', 'api.whatsapp.com']),
  };
}
