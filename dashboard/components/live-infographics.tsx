import Link from 'next/link';
import type { PublicStats } from '@/lib/contracts';

const SOURCE_COLORS: Record<string, string> = {
  ojk_satgas_pasti: '#c77c1a',
  bappebti_illegal: '#a85a1c',
  community: '#9b4429',
  curated_seed: '#5c7c89',
  urlhaus_abuse_ch: '#12342d',
  phishtank: '#3b7a57',
  openphish: '#74a03a',
  threatfox_abuse_ch: '#24594d',
  phishing_database: '#4e8a42',
  crypto_scam_domains: '#7a6328',
  hagezi_tif: '#2d6a62',
  cert_pl_phishing: '#336b87',
  phishing_army: '#6a4c93',
  social_public_x: '#8b5e34',
};

const SOURCE_TYPE_BADGE: Record<string, string> = {
  threat_feed: 'Global Threat-Intel',
  regulatory_list: 'Resmi Indonesia (OJK/Bappebti)',
  auto_extracted: 'Laporan Publik X (≥3 Akun)',
  curated_seed: 'Lokal Indonesia',
  community: 'Komunitas Indonesia',
};

function formatSyncDate(iso: string | null): string {
  if (!iso) return 'Belum disinkronkan';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date(iso)) + ' WIB';
  } catch {
    return iso.slice(0, 16);
  }
}

type LiveInfographicsProps = {
  stats: PublicStats | null;
  live: boolean;
  whatsappUrl?: string;
};

export function LiveInfographics({ stats, live, whatsappUrl }: LiveInfographicsProps) {
  const totalIndicators = stats?.total_indicators ?? 0;
  const urlDomainCount = stats?.by_type.url_domain ?? 0;
  const ojkCount = stats?.by_type.illegal_entity ?? 0;
  const communityAndContactCount =
    (stats?.by_type.phone ?? 0) +
    (stats?.by_type.bank_account ?? 0) +
    (stats?.total_community_reports ?? 0);

  const localTotal = stats?.by_scope?.indonesia_local.total ?? ojkCount + (stats?.by_type.phone ?? 0) + (stats?.by_type.bank_account ?? 0);
  const globalTotal = stats?.by_scope?.global_threat_intel.total ?? urlDomainCount;

  const sources = stats?.by_source ?? [];
  const totalSourceRecords = sources.reduce((sum, s) => sum + s.count, 0);
  const topCategories = stats?.top_categories ?? [];
  const maxCategoryCount = Math.max(1, ...topCategories.map((c) => c.count));

  // Pure SVG Donut geometry (r = 54, circumference = 2 * PI * 54 ≈ 339.292)
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let cumulativeOffset = 0;
  const donutSegments = sources
    .filter((s) => s.count > 0)
    .map((s) => {
      const ratio = totalSourceRecords > 0 ? s.count / totalSourceRecords : 0;
      const dashLength = Math.max(2, ratio * circumference);
      const segment = {
        source: s.source,
        label: s.label,
        color: SOURCE_COLORS[s.source] || '#3b7a57',
        dashArray: `${dashLength.toFixed(2)} ${(circumference - dashLength).toFixed(2)}`,
        dashOffset: (-cumulativeOffset).toFixed(2),
      };
      cumulativeOffset += dashLength;
      return segment;
    });

  return (
    <section className="landing-section infographics-section" aria-labelledby="transparency-title">
      <div className="infographics-head">
        <div>
          <p className="landing-kicker">01 / Transparansi Database SELIDIKI</p>
          <h2 id="transparency-title">Infografis Indikator Ancaman Live</h2>
          <p className="landing-lead">
            Seluruh angka di bawah dibaca langsung dari basis data lokal SQLite WAL SELIDIKI — tanpa angka rekaan. Data diperbarui otomatis dari umpan ancaman publik gratis &amp; rilis resmi OJK Satgas PASTI.
          </p>
        </div>
        <div className="sync-meta-pill">
          <span className="eyebrow">Pembaruan Terakhir</span>
          <strong>{stats?.last_updated_at ? formatSyncDate(stats.last_updated_at) : 'Menunggu sync'}</strong>
        </div>
      </div>

      {!live && (
        <p className="note warning">
          Statistik live sedang dimuat atau koneksi API lokal sedang memulihkan diri. Halaman akan menampilkan angka terbaru saat sinkronisasi selesai.
        </p>
      )}

      <div className="kpi-grid kpi-grid-5" aria-label="Ringkasan statistik indikator ancaman">
        <article className="kpi-card">
          <span className="eyebrow">Total Indikator</span>
          <strong className="kpi-value">{totalIndicators.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Total entitas &amp; sinyal aktif terlacak</span>
        </article>
        <article className="kpi-card kpi-card-url">
          <span className="eyebrow">Link Phishing &amp; Malware</span>
          <strong className="kpi-value">{urlDomainCount.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">URL &amp; domain aktif (URLhaus, PhishTank, OpenPhish)</span>
        </article>
        <article className="kpi-card kpi-card-ojk">
          <span className="eyebrow">Entitas Ilegal (OJK)</span>
          <strong className="kpi-value">{ojkCount.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Pinjol, investasi &amp; gadai ilegal Satgas PASTI</span>
        </article>
        <article className="kpi-card kpi-card-comm">
          <span className="eyebrow">Nomor, Rekening &amp; Laporan</span>
          <strong className="kpi-value">{communityAndContactCount.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Hash nomor HP/rekening &amp; kontribusi publik</span>
        </article>
        <article className="kpi-card kpi-card-sync">
          <span className="eyebrow">Sumber Aktif</span>
          <strong className="kpi-value">
            {sources.filter((s) => s.count > 0 || s.status === 'SUCCESS').length}
            <small> / {sources.length || 6}</small>
          </strong>
          <span className="kpi-sub">Feed publik gratis &amp; daftar otoritas</span>
        </article>
      </div>

      <div className="pair" aria-label="Pemisahan data lokal Indonesia dan indikator global">
        <article className="paper-card stack">
          <p className="eyebrow">Cakupan 01 · Data Lokal &amp; Resmi Indonesia</p>
          <h3>{localTotal.toLocaleString('id-ID')} entitas lokal &amp; regulator</h3>
          <p className="muted">
            Berasal dari rilis resmi <Link href="/pinjol-ilegal" className="text-link">OJK Satgas PASTI</Link> ({ojkCount.toLocaleString('id-ID')} catatan) serta laporan komunitas yang di-hash dengan <code>HMAC-SHA256</code>.
          </p>
        </article>
        <article className="paper-card stack">
          <p className="eyebrow">Cakupan 02 · Indikator Ancaman Global</p>
          <h3>{globalTotal.toLocaleString('id-ID')} URL &amp; domain siber terbuka</h3>
          <p className="muted">
            Diambil dari open threat-intel feeds publik (URLhaus, OpenPhish, PhishTank, CERT.PL Warning List, Phishing Army, HaGeZi TIF, Malware-Filter, Phishing.Database, dan Web3 blocklist) sebagai peringatan dini tautan berbahaya — bukan data pelaporan lokal Indonesia.
          </p>
        </article>
      </div>

      <div className="charts-grid">
        <article className="paper-card stack" aria-labelledby="chart-source-title">
          <div>
            <p className="eyebrow">Proporsi Sumber Data</p>
            <h3 id="chart-source-title" className="chart-heading">Distribusi Indikator per Sumber</h3>
          </div>

          <div className="donut-layout">
            <div className="donut-wrap" aria-hidden="true">
              <svg viewBox="0 0 140 140" className="donut-svg">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="#e3e6d9"
                  strokeWidth="18"
                />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.source}
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="18"
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    transform="rotate(-90 70 70)"
                  />
                ))}
              </svg>
              <div className="donut-center">
                <strong>{totalSourceRecords.toLocaleString('id-ID')}</strong>
                <small>entitas</small>
              </div>
            </div>

            <ul className="source-legend">
              {sources.map((src) => {
                const pct =
                  totalSourceRecords > 0
                    ? ((src.count / totalSourceRecords) * 100).toFixed(1)
                    : '0.0';
                const color = SOURCE_COLORS[src.source] || '#3b7a57';
                return (
                  <li key={src.source} className="source-legend-row">
                    <div className="source-legend-top">
                      <span className="source-name-wrap">
                        <span className="swatch" style={{ backgroundColor: color }} aria-hidden="true" />
                        <strong>{src.label}</strong>
                        <span className="source-type-tag">
                          {SOURCE_TYPE_BADGE[src.source_type] || src.source_type}
                        </span>
                      </span>
                      <span className="mono source-count">
                        {src.count.toLocaleString('id-ID')} ({pct}%)
                      </span>
                    </div>
                    <div className="source-legend-meta">
                      <span>Status: {src.status}</span>
                      <span>Sync: {formatSyncDate(src.last_synced_at)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </article>

        <article className="paper-card stack" aria-labelledby="chart-cat-title">
          <div>
            <p className="eyebrow">Jenis Ancaman Teratas</p>
            <h3 id="chart-cat-title" className="chart-heading">Distribusi Kategori Indikator</h3>
          </div>

          {topCategories.length > 0 ? (
            <ul className="cat-bars">
              {topCategories.map((cat) => {
                const widthPct = Math.max(3, Math.round((cat.count / maxCategoryCount) * 100));
                return (
                  <li key={cat.category} className="cat-bar-item">
                    <div className="cat-bar-head">
                      <strong>{cat.label}</strong>
                      <span className="mono">
                        {cat.count.toLocaleString('id-ID')} ({cat.percentage}%)
                      </span>
                    </div>
                    <div className="cat-bar-track" role="presentation">
                      <div className="cat-bar-fill" style={{ width: `${widthPct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="note">
              Belum ada kategori terindeks. Jalankan sinkronisasi feed publik untuk mengisi distribusi kategori ancaman secara otomatis.
            </p>
          )}

          <p className="muted text-sm">
            Persentase dihitung langsung terhadap total entitas aktif pada basis data SQLite SELIDIKI. Indikator umpan otomatis bersifat peringatan dini dan bukan vonis hukum.
          </p>
        </article>
      </div>

      <aside className="trust-action-strip" aria-label="Kepatuhan privasi dan aksi cepat">
        <div className="trust-copy">
          <p className="eyebrow">Privasi UU PDP No. 27/2022 &amp; Status Netral</p>
          <p>
            Nomor HP dan rekening disimpan sebagai hash <code>HMAC-SHA256</code> (tanpa unggah kontak &amp; nol media mentah ke AI pihak ketiga). Entitas tanpa laporan selalu ditampilkan <em>Belum ada laporan tercatat — tetap waspada</em>.
          </p>
        </div>
        <div className="form-actions">
          <Link className="btn" href="/radar">Lihat Radar Modus ↗</Link>
          <Link className="btn secondary" href="/lapor">Laporkan Penipuan</Link>
          <Link className="btn secondary" href="/privacy">Privasi UU PDP</Link>
          {whatsappUrl && (
            <a className="btn wa-cta-btn" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
              Bot WhatsApp ↗
            </a>
          )}
        </div>
      </aside>
    </section>
  );
}
