import 'server-only';
import { blogApi } from '@/lib/blog-api';
import './whatsapp-monitor.css';

type Status = {
  config: Record<string, 'SET' | 'MISSING'>;
  channelConfig?: Record<string, 'SET' | 'MISSING'>;
  metrics: {
    events: number;
    today: number;
    month: number;
    reports: number;
    lastMessageAt: string | null;
    globalMonthlyLimit?: number;
    softCapThreshold?: number;
    globalUsedThisMonth?: number;
    softCapReached?: boolean;
    hardCapReached?: boolean;
    quotaHardCapEvents?: number;
    telegramMonth?: number;
  };
  telegram?: {
    configured: boolean;
    webhookSecretConfigured: boolean;
    username: string | null;
    month: number;
  };
};

const callback = 'https://selidiki.id/api/v1/webhooks/whatsapp';
const tgCallback = 'https://selidiki.id/api/v1/webhooks/telegram';
const privacy = 'https://selidiki.id/privacy';
const integer = new Intl.NumberFormat('id-ID');
const wib = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });

export async function WhatsAppMonitor() {
  let data: Status | null = null;
  try {
    const res = await blogApi('admin/whatsapp/status', undefined, true);
    if (res.ok) data = await res.json();
  } catch { /* The existing moderation tools remain available. */ }
  const metrics = data?.metrics;
  const limit = metrics?.globalMonthlyLimit ?? 950;
  const used = metrics?.globalUsedThisMonth ?? 0;
  const softCap = metrics?.softCapThreshold ?? Math.floor(limit * 0.8);
  const quotaState = metrics?.hardCapReached
    ? 'HARD CAP AKTIF (API dihentikan)'
    : metrics?.softCapReached
      ? 'SOFT CAP ≥80% (CTA Web/Telegram aktif)'
      : 'AMAN (di bawah 80% kuota)';

  return <section className="wa-monitor" aria-labelledby="wa-monitor-title">
    <header><p className="eyebrow">Operasional / Kanal masuk · Meta 2026 &amp; Telegram Rp 0</p><h2 id="wa-monitor-title">Monitor Kuota Bot WhatsApp &amp; Telegram</h2>
      <p>Snapshot saat halaman dimuat. Bot WA memakai One-Reply Funnel dengan batas aman {integer.format(limit)}/1.000 pesan gratis Meta per bulan (Rp 0).</p></header>
    {metrics && data ? <>
      <dl className="wa-monitor-metrics">
        {([
          ['Kuota WA Global (32h)', `${integer.format(used)} / ${integer.format(limit)}`],
          ['Soft Cap (80%)', integer.format(softCap)],
          ['Blokir Hard Cap', integer.format(metrics.quotaHardCapEvents ?? 0)],
          ['Cek Telegram (bulan ini)', integer.format(data.telegram?.month ?? metrics.telegramMonth ?? 0)],
          ['Event WA tercatat', integer.format(metrics.events)],
          ['Laporan WA', integer.format(metrics.reports)],
        ] as const).map(([title, value]) =>
          <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}
      </dl>
      <p><strong>Status Kuota Meta 2026:</strong> {quotaState}</p>
      <p><strong>Status Telegram Bot Rp 0:</strong> {data.telegram?.configured ? (data.telegram.webhookSecretConfigured ? 'SIAP & AKTIF' : 'BUTUH TELEGRAM_WEBHOOK_SECRET') : 'MENUNGGU TOKEN @BotFather'}{data.telegram?.username ? ` (@${data.telegram.username})` : ''}</p>
      <p>Pesan WA terakhir tercatat: {metrics.lastMessageAt ? `${wib.format(new Date(metrics.lastMessageAt))} WIB` : 'Belum ada'}</p>
      <dl className="wa-monitor-config">{Object.entries({ ...data.config, ...(data.channelConfig || {}) }).map(([key, status]) =>
        <div key={key}><dt><code>{key}</code></dt><dd data-status={status}>{status}</dd></div>)}</dl>
    </> : <p role="status">Metrik belum tersedia. Muat ulang halaman untuk mencoba lagi.</p>}
    <label>WhatsApp Webhook Callback URL<input readOnly value={callback} /></label>
    <label>Telegram Webhook Callback URL<input readOnly value={tgCallback} /></label>
    <p>Privacy Policy URL: <a href={privacy}>{privacy}</a></p>
    <h3>Checklist aktivasi kanal Rp 0</h3>
    <ol><li><strong>Telegram Bot (disarankan, tanpa batas 1.000 pesan):</strong> buat bot via <code>@BotFather</code>, isi <code>TELEGRAM_BOT_TOKEN</code> &amp; <code>TELEGRAM_WEBHOOK_SECRET</code> di <code>.env.production</code>, lalu daftarkan webhook.</li>
      <li><strong>WhatsApp Cloud API (Meta 2026):</strong> gunakan nomor khusus beta, pertahankan hard cap <code>950</code>, dan jangan meminta NIK/KTP/foto kartu di chat WA.</li>
      <li>Tempel callback dan verify token di Meta, pilih <strong>Verify and Save</strong>, lalu subscribe <code>messages</code>.</li></ol>
  </section>;
}
