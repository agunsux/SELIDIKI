import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Bar } from '@/components/risk';
import { categories, type PublicStats, type RadarSummary } from '@/lib/contracts';
import { readPublicStats, readRadarSummary } from '@/lib/proxy';
import {
  buildBreadcrumbSchema,
  buildDatasetSchema,
  serializeJsonLd,
} from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Radar Modus',
  description: 'Statistik agregat anonim tren modus penipuan digital dan sinyal teks pada jaringan SELIDIKI Public Beta.',
  alternates: { canonical: '/radar' },
};

const SIGNAL_NAMES: Record<string, string> = {
  APK_MALWARE_LURE: 'Lampiran .APK / undangan / resi palsu',
  OTP_PIN_REQUEST: 'Permintaan OTP, PIN, atau CVV',
  PHISHING_LINK: 'Tautan phishing / pemendek URL',
  FAKE_PRIZE: 'Iming-iming hadiah / undian palsu',
  NON_ESCROW_DP_PRESSURE_COD_REFUSAL: 'Desakan DP / tolak COD & rekber',
  URGENCY_IMPERSONATION: 'Tekanan urgensi / penyamaran pihak resmi',
};

const EMPTY_RADAR: RadarSummary = {
  betaMode: true,
  monetizationEnabled: false,
  generatedAt: new Date(0).toISOString(),
  stats: {
    totalEntitiesTracked: 0,
    approvedReportsTotal: 0,
    pendingReportsTotal: 0,
    lookupsLast7d: 0,
    scansLast7d: 0,
  },
  categoriesVerifiedOnly: true,
  topCategories: [],
  topSignals: [],
  topProvinces: [],
  privacyNotice:
    'Seluruh angka pada Radar Modus merupakan statistik agregat anonim tanpa nomor telepon, rekening, atau data pribadi pengguna.',
};

async function loadRadar(): Promise<{ data: RadarSummary; live: boolean }> {
  try {
    const res = await readRadarSummary();
    if (!res.ok) return { data: EMPTY_RADAR, live: false };
    const json = (await res.json()) as RadarSummary;
    return { data: json, live: true };
  } catch {
    return { data: EMPTY_RADAR, live: false };
  }
}

export default async function RadarPage() {
  await connection();
  const origin = getSiteOrigin();
  const canonical = `${origin}/radar`;
  const [{ data, live }, publicStats] = await Promise.all([
    loadRadar(),
    readPublicStats()
      .then(async (res) => (res.ok ? ((await res.json()) as PublicStats) : null))
      .catch(() => null),
  ]);
  const maxCat = Math.max(1, ...data.topCategories.map((c) => c.count));
  const maxSig = Math.max(1, ...data.topSignals.map((s) => s.count));
  const weekly = data.weeklyTrends;
  const maxDaily = weekly
    ? Math.max(1, ...weekly.dailySeries.map((d) => d.reports + d.lookups + d.scans))
    : 1;
  const categoryModusLinks: Record<string, string> = {
    apk_malware: '/modus/file-apk-undangan-kurir-tilang',
    phishing: '/modus/phishing-mobile-banking-tarif-transfer',
    fake_cs: '/modus/social-engineering-mengaku-keluarga-polisi-pajak',
    illegal_loan: '/modus/pinjol-ilegal-teror-dc',
    fake_investment: '/modus/investasi-bodong-trading-crypto-scam',
    marketplace_scam: '/modus/penipuan-segitiga-jual-beli-rekening-mencurigakan',
    dp_scam: '/modus/penipuan-segitiga-jual-beli-rekening-mencurigakan',
    social_engineering: '/modus/pengambilalihan-whatsapp-otp-call-forwarding',
  };

  const localTotal = publicStats?.by_scope?.indonesia_local.total ?? publicStats?.by_type.illegal_entity ?? 0;
  const globalTotal = publicStats?.by_scope?.global_threat_intel.total ?? publicStats?.by_type.url_domain ?? 0;

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildDatasetSchema({
        origin,
        id: 'radar-modus-dataset',
        name: 'Radar Modus Penipuan Digital & Indikator Ancaman — SELIDIKI Indonesia',
        description:
          'Statistik agregat anonim tren kategori penipuan Indonesia, sinyal pesan berbahaya, data resmi OJK Satgas PASTI, dan indikator threat-intel global.',
        url: canonical,
        keywords: ['radar modus penipuan', 'statistik penipuan digital', 'OJK Satgas PASTI', 'phishing Indonesia'],
        dateModified: publicStats?.last_updated_at || data.generatedAt,
      }),
      buildBreadcrumbSchema([
        [origin, 'Beranda'],
        [canonical, 'Radar Modus'],
      ]),
    ],
  };

  return (
    <div className="stack">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
      <header className="section-head">
        <p className="eyebrow">Radar Modus · Agregat Anonim</p>
        <h1>Tren Indikasi Risiko Publik</h1>
        <p>
          Ringkasan kategori laporan dan sinyal pola pesan yang terdeteksi secara anonim pada sistem SELIDIKI Public Beta. Tidak ada nomor HP, rekening, maupun data pribadi yang ditampilkan di halaman ini.
        </p>
      </header>

      {!live && (
        <p className="note warning">
          Data agregat sedang disinkronkan atau server API lokal belum terjangkau. Angka akan tampil otomatis saat koneksi aktif.
        </p>
      )}

      <section className="kpi-grid" aria-label="Statistik agregat anonim">
        <article className="kpi-card">
          <span className="eyebrow">Entitas Terpantau</span>
          <strong className="kpi-value">{data.stats.totalEntitiesTracked.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Total nomor &amp; rekening terindeks (hash HMAC)</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Laporan Terverifikasi</span>
          <strong className="kpi-value">{data.stats.approvedReportsTotal.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Lolos moderasi dan berkontribusi pada skor</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Antrean Moderasi</span>
          <strong className="kpi-value">{data.stats.pendingReportsTotal.toLocaleString('id-ID')}</strong>
          <span className="kpi-sub">Menunggu tinjauan · belum menaikkan skor publik</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Aktivitas 7 Hari</span>
          <strong className="kpi-value">
            {(data.stats.lookupsLast7d + data.stats.scansLast7d).toLocaleString('id-ID')}
          </strong>
          <span className="kpi-sub">
            {data.stats.lookupsLast7d.toLocaleString('id-ID')} cek entitas · {data.stats.scansLast7d.toLocaleString('id-ID')} pindai pesan
          </span>
        </article>
      </section>

      {weekly && (
        <section className="paper-card stack" aria-labelledby="radar-weekly-title">
          <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div>
              <p className="eyebrow">Tren 7 Hari Terakhir · Agregat Anonim</p>
              <h2 id="radar-weekly-title">Aktivitas &amp; Modus Mingguan</h2>
            </div>
            <Link href="/sanggah" className="text-link">Ajukan Sanggahan ↗</Link>
          </div>

          {weekly.hasLowVolume ? (
            <p className="note" style={{ margin: 0 }}>
              Volume 7 hari terakhir masih bertumbuh ({weekly.totalReports} laporan · {weekly.totalLookups} cek entitas · {weekly.totalScans} pindai teks). Grafik tren akan semakin informatif seiring masuknya laporan komunitas.
            </p>
          ) : (
            <div className="stack">
              {weekly.dailySeries.map((day) => {
                const total = day.reports + day.lookups + day.scans;
                return (
                  <Bar
                    key={day.date}
                    name={`${day.date} (${day.reports} lapor · ${day.lookups} cek · ${day.scans} pindai)`}
                    value={Math.round((total / maxDaily) * 100)}
                  />
                );
              })}
            </div>
          )}

          {weekly.byCategory.length > 0 && (
            <div className="inline">
              {weekly.byCategory.map((item) => {
                const label = `${categories[item.category] || item.category}: ${item.count}`;
                const href = categoryModusLinks[item.category] || '/modus';
                return (
                  <Link key={item.category} href={href} className="pill">
                    {label} ↗
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      <div className="pair">
        <section className="paper-card stack" aria-labelledby="radar-cat-title">
          <div>
            <p className="eyebrow">Kategori Laporan</p>
            <h2 id="radar-cat-title">Modus Paling Banyak Dilaporkan</h2>
            <p className="muted">
              {data.categoriesVerifiedOnly
                ? 'Dihitung dari laporan komunitas yang telah melalui moderasi.'
                : 'Menampilkan distribusi awal termasuk antrean moderasi Public Beta.'}
            </p>
          </div>
          {data.topCategories.length > 0 ? (
            <div className="stack">
              {data.topCategories.map((item) => (
                <Bar
                  key={item.category}
                  name={`${categories[item.category] || item.category} (${item.count})`}
                  value={Math.round((item.count / maxCat) * 100)}
                />
              ))}
            </div>
          ) : (
            <p className="note">
              Belum ada akumulasi kategori laporan di lingkungan ini. Gunakan <Link href="/lapor" className="text-link">formulir laporan</Link> untuk membantu pemetaan komunitas.
            </p>
          )}
        </section>

        <section className="paper-card stack" aria-labelledby="radar-sig-title">
          <div>
            <p className="eyebrow">Pola Teks 30 Hari</p>
            <h2 id="radar-sig-title">Sinyal Mesin Aturan Lokal</h2>
            <p className="muted">Pemicu kata kunci dan tautan yang paling sering ditemukan saat pemindaian teks chat.</p>
          </div>
          {data.topSignals.length > 0 ? (
            <div className="stack">
              {data.topSignals.map((sig) => (
                <Bar
                  key={sig.signalType}
                  name={`${SIGNAL_NAMES[sig.signalType] || sig.signalType} (${sig.count})`}
                  value={Math.round((sig.count / maxSig) * 100)}
                />
              ))}
            </div>
          ) : (
            <p className="note">
              Belum ada pemicu pola teks dalam 30 hari terakhir. Coba pindai cuplikan chat di <Link href="/check" className="text-link">SELIDIKI Check</Link>.
            </p>
          )}
        </section>
      </div>

      {data.topProvinces.length > 0 && (
        <section className="paper-card stack" aria-labelledby="radar-prov-title">
          <div>
            <p className="eyebrow">Sebaran Wilayah Anonim</p>
            <h2 id="radar-prov-title">Provinsi Pelaporan Terbanyak</h2>
          </div>
          <div className="inline">
            {data.topProvinces.map((prov) => (
              <span key={prov.province} className="pill">
                {prov.province}: {prov.count}
              </span>
            ))}
          </div>
        </section>
      )}

      <section className="pair" aria-label="Pemisahan Data Lokal Indonesia vs Indikator Global">
        <article className="paper-card stack">
          <p className="eyebrow">Data Lokal &amp; Resmi Indonesia</p>
          <h3>{localTotal.toLocaleString('id-ID')} entitas lokal &amp; regulator</h3>
          <p className="muted">
            Mencakup daftar <Link href="/pinjol-ilegal" className="text-link">OJK Satgas PASTI</Link> dan laporan komunitas terindeks HMAC-SHA256.
          </p>
        </article>
        <article className="paper-card stack">
          <p className="eyebrow">Indikator Ancaman Global</p>
          <h3>{globalTotal.toLocaleString('id-ID')} URL &amp; domain terbuka</h3>
          <p className="muted">
            Berasal dari feed threat-intel global commercial-safe (PhishTank Verified dan CERT.PL Warning List) serta pemeriksaan real-time URL Shield (Unshorten anti-SSRF, RDAP, dan Google Web Risk opsional).
          </p>
        </article>
      </section>

      <section className="note">
        <p>{data.privacyNotice}</p>
        <div className="form-actions" style={{ marginTop: '0.65rem' }}>
          <Link className="btn" href="/check">Cek Nomor / Pesan Sekarang</Link>
          <Link className="btn secondary" href="/laporan-terbaru">Direktori Laporan Terbaru</Link>
          <Link className="btn secondary" href="/pinjol-ilegal">Direktori Pinjol Ilegal OJK</Link>
          <Link className="btn secondary" href="/pinjol-legal">Direktori Pindar Berizin OJK</Link>
          <Link className="btn secondary" href="/modus">Baca Panduan Modus</Link>
          <Link className="btn secondary" href="/metodologi">Metodologi Skor</Link>
          <Link className="btn secondary" href="/privacy">Kebijakan Privasi UU PDP</Link>
        </div>
      </section>
    </div>
  );
}
