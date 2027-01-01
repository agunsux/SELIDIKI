import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountLogoutButton } from '@/components/account-actions';
import { AdminPasswordCard } from '@/components/admin-password-card';
import { AdminUsersPanel } from '@/components/admin-users-panel';
import { BlogLogin } from '@/components/blog-editor';
import { BulkImportPanel } from '@/components/bulk-import-panel';
import { Moderation } from '@/components/moderation';
import { SellerModeration } from '@/components/seller-moderation';
import { VerifiedSellerModeration } from '@/components/verified-seller-moderation';
import { WhatsAppMonitor } from '@/components/whatsapp-monitor';
import { getAdminIdentity } from '@/lib/admin-session';
import { blogApi } from '@/lib/blog-api';
import type { PublicStats } from '@/lib/contracts';
import { modusCatalog } from '@/lib/modus-catalog';
import { readOjkDirectory } from '@/lib/ojk-api';
import { readAdminMetrics, readPublicStats } from '@/lib/proxy';

export const metadata: Metadata = {
  title: 'Admin Panel',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

type BlogSummary = {
  counts?: {
    total?: number;
    published?: number;
    scheduled?: number;
    draft?: number;
  };
};

type MonthlyAutomationSummary = {
  scheduleLabel: string;
  nextScheduledAt: string;
  lastRunAt: string | null;
  lastRunStatus: string;
  lastProvider: string;
  providerStatus: 'ACTIVE' | 'WAITING_GITHUB_SECRET';
  stagingRows: number;
  stagingCandidates: number;
  promotedActive: number;
  phonesDecayed: number;
};

function formatWibDate(iso: string | null): string {
  if (!iso) return 'Belum pernah berjalan';
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return iso;
  return (
    new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(d) + ' WIB'
  );
}

export default async function AdminPage() {
  const admin = await getAdminIdentity();

  if (!admin) {
    return (
      <div className="stack">
        <header className="section-head">
          <p className="eyebrow">Ruang kerja / Akses administrator</p>
          <h1>Admin Panel SELIDIKI</h1>
          <p>Masuk dengan akun administrator (<code>admin@selidiki.id</code>) untuk mengelola pengguna, moderasi laporan, WhatsApp Bot, dan jadwal blog.</p>
        </header>
        <BlogLogin title="Masuk Admin Panel (admin@selidiki.id)" />
        <details className="paper-card narrow">
          <summary className="muted" style={{ cursor: 'pointer' }}>
            Masuk dengan Token JWT Moderator (Legacy)
          </summary>
          <div style={{ marginTop: '1rem' }}>
            <Moderation />
          </div>
        </details>
      </div>
    );
  }

  let publicStats: PublicStats | null = null;
  let blogSummary: BlogSummary | null = null;
  let monthlyAutomation: MonthlyAutomationSummary | null = null;
  const ojkDir = await readOjkDirectory({ limit: 300 });

  try {
    const statsRes = await readPublicStats();
    if (statsRes.ok) publicStats = (await statsRes.json()) as PublicStats;
  } catch {
    // Non-fatal
  }

  try {
    const metricsRes = await readAdminMetrics();
    if (metricsRes.ok) {
      const m = (await metricsRes.json()) as { monthlyAutomation?: MonthlyAutomationSummary };
      monthlyAutomation = m.monthlyAutomation || null;
    }
  } catch {
    // Non-fatal
  }

  try {
    const blogRes = await blogApi('admin/blog?limit=1', undefined, true);
    if (blogRes.ok) blogSummary = (await blogRes.json()) as BlogSummary;
  } catch {
    // Non-fatal
  }

  const fmt = new Intl.NumberFormat('id-ID');
  const localTotal = publicStats?.by_scope?.indonesia_local.total ?? publicStats?.by_type.illegal_entity ?? 0;
  const globalTotal = publicStats?.by_scope?.global_threat_intel.total ?? publicStats?.by_type.url_domain ?? 0;
  const ojkPagesCount = ojkDir?.total ?? 0;
  const modusPagesCount = modusCatalog.length;
  const blogPublishedCount = blogSummary?.counts?.published ?? 0;
  const blogScheduledCount = blogSummary?.counts?.scheduled ?? 0;
  const corePublicCount = 17;
  const totalSitemapUrls = corePublicCount + ojkPagesCount + modusPagesCount + blogPublishedCount;
  const indexNowConfigured = Boolean(process.env.INDEXNOW_KEY?.trim());

  return (
    <div className="stack">
      <header className="section-head">
        <p className="eyebrow">Ruang kerja / Administrator</p>
        <h1>Admin Panel SELIDIKI</h1>
        <p>Pantau indikator sistem, kelola pengguna terdaftar, moderasi laporan &amp; sanggahan, serta jadwalkan blog edukasi.</p>
      </header>

      <section className="paper-card admin-bar" aria-label="Sesi administrator aktif">
        <div>
          <p className="eyebrow">Sesi Administrator Aktif</p>
          <strong>{admin.fullName}</strong>{' '}
          <span className="mono muted">({admin.email})</span>
        </div>
        <div className="form-actions">
          <Link href="/admin/blog" className="btn secondary">
            Kelola Blog &amp; Jadwal
          </Link>
          <AccountLogoutButton label="Keluar Admin" redirectTo="/login" />
        </div>
      </section>

      {admin.source === 'account' && <AdminPasswordCard />}
      <VerifiedSellerModeration />
      <SellerModeration />

      <section className="stack" aria-label="Ringkasan sistem">
        <div className="kpi-grid">
          <article className="kpi-card">
            <span className="eyebrow">Total Indikator Aktif</span>
            <strong className="kpi-value">{fmt.format(publicStats?.total_indicators ?? 0)}</strong>
            <span className="kpi-sub">Lokal ID: {fmt.format(localTotal)} · Global: {fmt.format(globalTotal)}</span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">OJK Satgas PASTI</span>
            <strong className="kpi-value">{fmt.format(publicStats?.by_type.illegal_entity ?? 0)}</strong>
            <span className="kpi-sub">Direktori /pinjol-ilegal: {fmt.format(ojkPagesCount)} entitas</span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">Artikel Blog</span>
            <strong className="kpi-value">{fmt.format(blogSummary?.counts?.total ?? 0)}</strong>
            <span className="kpi-sub">
              Terbit: {fmt.format(blogPublishedCount)} · Terjadwal: {fmt.format(blogScheduledCount)}
            </span>
          </article>
        </div>
      </section>

      <section className="paper-card stack" aria-labelledby="seo-geo-audit-title">
        <div className="form-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <p className="eyebrow">Mesin Pertumbuhan Organik · Audit</p>
            <h2 id="seo-geo-audit-title">SEO &amp; GEO Readiness (v1.7)</h2>
          </div>
          <div className="form-actions">
            <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="btn secondary">
              sitemap.xml ↗
            </a>
            <a href="/llms.txt" target="_blank" rel="noopener noreferrer" className="btn secondary">
              llms.txt ↗
            </a>
            <a href="/feed.xml" target="_blank" rel="noopener noreferrer" className="btn secondary">
              feed.xml ↗
            </a>
          </div>
        </div>
        <div className="kpi-grid">
          <article className="kpi-card">
            <span className="eyebrow">Estimasi URL Sitemap</span>
            <strong className="kpi-value">{fmt.format(totalSitemapUrls)}</strong>
            <span className="kpi-sub">
              Core {corePublicCount} + OJK {ojkPagesCount} + Modus {modusPagesCount} + Blog {blogPublishedCount}
            </span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">Cakupan Data Jujur</span>
            <strong className="kpi-value">{fmt.format(localTotal)}</strong>
            <span className="kpi-sub">
              Data Lokal ID vs {fmt.format(globalTotal)} Indikator Global
            </span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">GEO &amp; RSS Endpoints</span>
            <strong className="kpi-value">AKTIF</strong>
            <span className="kpi-sub">/llms.txt · /llms-full.txt · /feed.xml · robots.txt</span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">IndexNow Ping</span>
            <strong className="kpi-value">{indexNowConfigured ? 'SIAP' : 'OPSIONAL'}</strong>
            <span className="kpi-sub">
              {indexNowConfigured ? 'INDEXNOW_KEY terpasang di server' : 'Set INDEXNOW_KEY untuk ping otomatis'}
            </span>
          </article>
        </div>
      </section>

      <section className="paper-card stack" aria-labelledby="monthly-automation-title">
        <div className="form-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <p className="eyebrow">Otomatisasi Bulanan · GitHub Actions (0 Cron VPS)</p>
            <h2 id="monthly-automation-title">Otomatisasi Bulanan (Tanggal 5 Tiap Bulan)</h2>
          </div>
          <span className="pill">
            Provider X: {monthlyAutomation?.providerStatus ?? 'WAITING_GITHUB_SECRET'}
          </span>
        </div>
        <div className="kpi-grid">
          <article className="kpi-card">
            <span className="eyebrow">Eksekusi Terakhir</span>
            <strong>{formatWibDate(monthlyAutomation?.lastRunAt ?? null)}</strong>
            <span className="kpi-sub">
              Status: {monthlyAutomation?.lastRunStatus ?? 'BELUM_PERNAH_JALAN'} · Provider:{' '}
              {monthlyAutomation?.lastProvider ?? 'none'}
            </span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">Jadwal Berikutnya</span>
            <strong>
              {monthlyAutomation?.nextScheduledAt
                ? formatWibDate(monthlyAutomation.nextScheduledAt)
                : 'Tanggal 5 bulan depan · 09:00 WIB'}
            </strong>
            <span className="kpi-sub">Setiap tanggal 5 · 09:00 WIB (02:00 UTC)</span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">Kandidat Staging</span>
            <strong className="kpi-value">{fmt.format(monthlyAutomation?.stagingCandidates ?? 0)}</strong>
            <span className="kpi-sub">
              {fmt.format(monthlyAutomation?.stagingRows ?? 0)} sinyal di social_signal_staging (&lt;3 akun)
            </span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">Entitas social_public_x Aktif</span>
            <strong className="kpi-value">{fmt.format(monthlyAutomation?.promotedActive ?? 0)}</strong>
            <span className="kpi-sub">
              No. HP recency decay (&gt;180 hari): {fmt.format(monthlyAutomation?.phonesDecayed ?? 0)}
            </span>
          </article>
        </div>
      </section>

      <WhatsAppMonitor />

      <BulkImportPanel />

      <AdminUsersPanel currentAdminEmail={admin.email} />

      <section className="stack" aria-label="Panel moderasi dan operasional">
        <h2>Moderasi, Lencana Usaha &amp; Operasional</h2>
        <Moderation sessionAuthenticated={true} />
      </section>
    </div>
  );
}
