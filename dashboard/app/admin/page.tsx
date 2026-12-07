import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountLogoutButton } from '@/components/account-actions';
import { AdminUsersPanel } from '@/components/admin-users-panel';
import { BlogLogin } from '@/components/blog-editor';
import { Moderation } from '@/components/moderation';
import { WhatsAppMonitor } from '@/components/whatsapp-monitor';
import { getAdminIdentity } from '@/lib/admin-session';
import { blogApi } from '@/lib/blog-api';
import { readPublicStats } from '@/lib/proxy';

export const metadata: Metadata = {
  title: 'Admin Panel',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

type PublicStats = {
  totalTrackedEntities?: number;
  ojkEntitiesCount?: number;
  phishTankUrlCount?: number;
  verifiedMerchantsCount?: number;
};

type BlogSummary = {
  counts?: {
    total?: number;
    published?: number;
    scheduled?: number;
    draft?: number;
  };
};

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

  try {
    const statsRes = await readPublicStats();
    if (statsRes.ok) publicStats = (await statsRes.json()) as PublicStats;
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

      <section className="stack" aria-label="Ringkasan sistem">
        <div className="kpi-grid">
          <article className="kpi-card">
            <span className="eyebrow">Entitas Terpantau</span>
            <strong className="kpi-value">{fmt.format(publicStats?.totalTrackedEntities ?? 0)}</strong>
            <span className="kpi-sub">OJK PASTI: {fmt.format(publicStats?.ojkEntitiesCount ?? 0)}</span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">URL / PhishTank</span>
            <strong className="kpi-value">{fmt.format(publicStats?.phishTankUrlCount ?? 0)}</strong>
            <span className="kpi-sub">Usaha terverifikasi: {fmt.format(publicStats?.verifiedMerchantsCount ?? 0)}</span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">Artikel Blog</span>
            <strong className="kpi-value">{fmt.format(blogSummary?.counts?.total ?? 0)}</strong>
            <span className="kpi-sub">
              Terbit: {fmt.format(blogSummary?.counts?.published ?? 0)} · Terjadwal: {fmt.format(blogSummary?.counts?.scheduled ?? 0)}
            </span>
          </article>
        </div>
      </section>

      <WhatsAppMonitor />

      <AdminUsersPanel currentAdminEmail={admin.email} />

      <section className="stack" aria-label="Panel moderasi dan operasional">
        <h2>Moderasi, Lencana Usaha &amp; Operasional</h2>
        <Moderation sessionAuthenticated={true} />
      </section>
    </div>
  );
}
