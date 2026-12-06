import 'server-only';
import { blogApi } from '@/lib/blog-api';
import './whatsapp-monitor.css';

type Status = { config: Record<string, 'SET' | 'MISSING'>; metrics: {
  events: number; today: number; month: number; reports: number; lastMessageAt: string | null;
} };

const callback = 'https://selidiki.id/api/v1/webhooks/whatsapp';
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
  return <section className="wa-monitor" aria-labelledby="wa-monitor-title">
    <header><p className="eyebrow">Operasional / Kanal masuk</p><h2 id="wa-monitor-title">WhatsApp Bot Monitor</h2>
      <p>Snapshot saat halaman dimuat. Hari dan bulan pemakaian dihitung dalam UTC.</p></header>
    {metrics && data ? <>
      <dl className="wa-monitor-metrics">
        {([['Event tercatat', metrics.events], ['Cek hari ini', metrics.today], ['Cek bulan ini', metrics.month], ['Laporan WA', metrics.reports]] as const).map(([title, value]) =>
          <div key={title}><dt>{title}</dt><dd>{integer.format(value)}</dd></div>)}
      </dl>
      <p>Pesan terakhir tercatat: {metrics.lastMessageAt ? `${wib.format(new Date(metrics.lastMessageAt))} WIB` : 'Belum ada'}</p>
      <dl className="wa-monitor-config">{Object.entries(data.config).map(([key, status]) =>
        <div key={key}><dt><code>{key}</code></dt><dd data-status={status}>{status}</dd></div>)}</dl>
    </> : <p role="status">Metrik belum tersedia. Muat ulang halaman untuk mencoba lagi.</p>}
    <label>Webhook Callback URL<input readOnly value={callback} /></label>
    <p>Privacy Policy URL: <a href={privacy}>{privacy}</a></p>
    <h3>Checklist aktivasi Meta</h3>
    <ol><li>Siapkan nomor khusus beta, cek batas gratis, dan jangan aktifkan pembayaran.</li>
      <li>Isi kredensial di VPS. Jangan masukkan secret ke browser selain verify token di dashboard resmi Meta.</li>
      <li>Tempel callback dan verify token di Meta, pilih <strong>Verify and Save</strong>, lalu subscribe <code>messages</code>.</li>
      <li>Kirim <code>MENU</code> dari ponsel uji; cek balasan dan metrik sebelum menampilkan CTA.</li></ol>
  </section>;
}