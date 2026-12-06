// Read-only WhatsApp webhook configuration check. Never print credentials or URLs.
const required = [
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_APP_SECRET',
  'API_PUBLIC_URL',
];

async function verifyWhatsAppConfig(env = process.env, fetchImpl = globalThis.fetch) {
  let valid = true;
  console.log('Pemeriksaan konfigurasi WhatsApp (tanpa menampilkan rahasia):');
  for (const key of required) {
    const present = Boolean(String(env[key] || '').trim());
    console.log(`[${present ? 'OK' : 'BELUM'}] ${key}`);
    if (!present) valid = false;
  }
  if (!valid) return false;

  let url;
  try {
    const base = new URL(env.API_PUBLIC_URL.trim());
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
    if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) || base.username || base.password) {
      throw new Error('invalid URL');
    }
    url = new URL('/api/v1/webhooks/whatsapp', base);
    url.searchParams.set('hub.mode', 'subscribe');
    url.searchParams.set('hub.verify_token', env.WHATSAPP_VERIFY_TOKEN.trim());
    url.searchParams.set('hub.challenge', 'selidiki_ping');
  } catch {
    console.log('[GAGAL] API_PUBLIC_URL harus menggunakan HTTPS (HTTP hanya untuk localhost).');
    return false;
  }

  try {
    const response = await fetchImpl(url.toString(), {
      method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000),
    });
    const body = await response.text();
    const passed = response.status === 200 && body === 'selidiki_ping';
    console.log(`[${passed ? 'OK' : 'GAGAL'}] Verifikasi challenge webhook (HTTP ${response.status}).`);
    return passed;
  } catch {
    console.log('[GAGAL] Webhook tidak dapat dijangkau atau waktu tunggu habis.');
    return false;
  }
}

if (require.main === module) {
  require('dotenv').config({ path: require('node:path').resolve(__dirname, '../../.env.production'), quiet: true });
  verifyWhatsAppConfig().then(ok => { if (!ok) process.exitCode = 1; });
}

module.exports = verifyWhatsAppConfig;