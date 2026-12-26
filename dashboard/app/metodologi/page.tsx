import type { Metadata } from 'next';
import Link from 'next/link';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  serializeJsonLd,
} from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';

export const metadata: Metadata = {
  title: 'Metodologi Skor Risiko & Transparansi Data SELIDIKI',
  description:
    'Penjelasan transparan cara kerja skor risiko SELIDIKI: Risk Accumulation, Velocity Scoring 24 jam, Community Confidence, pemisahan data lokal Indonesia vs global, serta kepatuhan UU PDP No. 27/2022.',
  alternates: { canonical: '/metodologi' },
  openGraph: {
    type: 'article',
    locale: 'id_ID',
    siteName: 'SELIDIKI',
    title: 'Metodologi Skor Risiko & Transparansi Data SELIDIKI',
    description:
      'Cara kerja penilaian risiko berbasis bukti, anti-manipulasi laporan, hak sanggah, dan hashing HMAC-SHA256 di SELIDIKI.',
  },
};

const METHODOLOGY_FAQS = [
  {
    question: 'Apakah laporan baru dari satu pengguna langsung menaikkan skor risiko publik?',
    answer:
      'Tidak. Setiap laporan baru masuk dengan status PENDING dan harus melewati moderasi atau verifikasi bukti sebelum berkontribusi pada akumulasi skor risiko publik.',
  },
  {
    question: 'Mengapa SELIDIKI memisahkan Data Lokal Indonesia dan Indikator Ancaman Global?',
    answer:
      'Agar publik dan analis mendapat konteks yang jujur: daftar OJK Satgas PASTI, Bappebti/Kemendag, 267 whitelist resmi BI/OJK, dan laporan komunitas mencerminkan konteks Indonesia, sedangkan feed commercial-safe seperti PhishTank dan CERT.PL Warning List merupakan indikator ancaman siber global.',
  },
  {
    question: 'Bagaimana jika pemilik nomor atau usaha merasa catatan skor tidak akurat?',
    answer:
      'Pemilik dapat mengajukan koreksi resmi melalui halaman Sanggahan (/sanggah) dengan menyertakan bukti pendukung untuk ditinjau moderator dan dicatat pada log audit.',
  },
];

export default function MetodologiPage() {
  const origin = getSiteOrigin();
  const canonical = `${origin}/metodologi`;

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildArticleSchema({
        origin,
        url: canonical,
        headline: 'Metodologi Penilaian Risiko & Transparansi Data SELIDIKI',
        description:
          'Dokumen transparansi arsitektur skor risiko SELIDIKI, Velocity Scoring, Community Confidence, pemisahan cakupan data, dan privasi UU PDP.',
        keywords: 'metodologi skor risiko, velocity scoring, UU PDP 27/2022, HMAC-SHA256, OJK Satgas PASTI',
      }),
      buildFaqSchema(METHODOLOGY_FAQS),
      buildBreadcrumbSchema([
        [origin, 'Beranda'],
        [canonical, 'Metodologi & Transparansi'],
      ]),
    ],
  };

  return (
    <div className="stack">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />

      <section className="hero">
        <p className="eyebrow">Transparansi Sistem · Audit &amp; Kepatuhan</p>
        <h1>Metodologi Skor &amp; Kejujuran Data.</h1>
        <p>
          SELIDIKI dirancang dengan prinsip <strong>skor transparan berbasis bukti</strong> (bukan kotak hitam).
          Setiap hasil pemeriksaan menguraikan asal sinyal, cakupan sumber data, dan jalur koreksi yang adil.
        </p>
      </section>

      <section className="paper-card stack" aria-labelledby="scoring-components">
        <h2 id="scoring-components">1. Komponen Penilaian Risiko (0–100)</h2>
        <div className="kpi-grid">
          <article className="kpi-card">
            <span className="eyebrow">01 · Risk Accumulation</span>
            <strong className="kpi-value">Audit Ledger</strong>
            <span className="kpi-sub">
              Perubahan skor hanya terjadi lewat moderasi terverifikasi, rilis resmi regulator, atau penyesuaian sanggahan yang tercatat di tabel riwayat skor.
            </span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">02 · Velocity Scoring</span>
            <strong className="kpi-value">0 → +25</strong>
            <span className="kpi-sub">
              Mendeteksi lonjakan laporan mendadak dalam jendela 24 jam agar serangan massal baru cepat terbaca.
            </span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">03 · Community Confidence</span>
            <strong className="kpi-value">Multi-Pelapor</strong>
            <span className="kpi-sub">
              Mengukur keragaman pelapor unik dan provinsi serta menerapkan penalti jika terdeteksi pola spam/bot.
            </span>
          </article>
          <article className="kpi-card">
            <span className="eyebrow">04 · Analisis Pola Pesan</span>
            <strong className="kpi-value">Aturan Lokal</strong>
            <span className="kpi-sub">
              Mesin aturan lokal memeriksa pemicu seperti lampiran .APK, permintaan OTP/PIN, desakan DP, dan penolakan COD tanpa mengirim pesan mentah ke pihak ketiga.
            </span>
          </article>
        </div>

        <h3>Tabel Bobot Velocity Scoring (Jendela 24 Jam)</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Jumlah Laporan Terverifikasi (24 Jam)</th>
                <th>Tambahan Bobot Velocity</th>
                <th>Interpretasi Sistem</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="mono">0 laporan</td>
                <td className="mono">+0 poin</td>
                <td>Tidak ada lonjakan aktivitas baru</td>
              </tr>
              <tr>
                <td className="mono">1 – 3 laporan</td>
                <td className="mono">+5 poin</td>
                <td>Aktivitas awal mulai terpantau</td>
              </tr>
              <tr>
                <td className="mono">4 – 10 laporan</td>
                <td className="mono">+15 poin</td>
                <td>Lonjakan sedang dalam 24 jam terakhir</td>
              </tr>
              <tr>
                <td className="mono">&gt; 10 laporan</td>
                <td className="mono">+25 poin</td>
                <td>Lonjakan tinggi (alert anomali aktif)</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div className="pair">
        <section className="paper-card stack" aria-labelledby="data-scope-heading">
          <h2 id="data-scope-heading">2. Pemisahan Data Lokal vs Global</h2>
          <p>
            Demi transparansi publik, SELIDIKI memisahkan secara eksplisit statistik sumber lokal Indonesia dari
            indikator ancaman siber global:
          </p>
          <ul className="modus-list">
            <li>
              <strong>Data Lokal &amp; Resmi Indonesia:</strong> Entitas ilegal dari rilis resmi{' '}
              <Link href="/pinjol-ilegal" className="text-link">OJK Satgas PASTI</Link>, rilis pemblokiran Bappebti/Kemendag,{' '}
              <Link href="/pinjol-legal" className="text-link">267 Whitelist Resmi BI/OJK</Link> (deteksi kloning merek), serta laporan komunitas terverifikasi.
            </li>
            <li>
              <strong>Indikator Ancaman Global (Commercial-Safe):</strong> Umpan phishing terbuka yang mengizinkan penggunaan komersial dengan atribusi — <strong>PhishTank Verified</strong> (Cisco Talos) dan <strong>CERT.PL Warning List</strong> (NASK).
            </li>
            <li>
              <strong>Real-Time URL Shield:</strong> Pengurai tautan pendek anti-SSRF, pembaca umur domain RDAP (<code>rdap.pandi.id</code> &amp; <code>rdap.org</code>), serta adapter opsional <strong>Google Web Risk</strong> (advisory) dan pencarian domain read-only URLScan.io.
            </li>
          </ul>
          <p className="muted text-sm">
            SELIDIKI tidak melakukan scraping terhadap basis data milik layanan lain maupun kontak pribadi pengguna.
          </p>
        </section>

        <section className="paper-card stack" aria-labelledby="uupdp-heading">
          <h2 id="uupdp-heading">3. Privasi UU PDP No. 27/2022 &amp; Hak Sanggah</h2>
          <ul className="modus-list">
            <li>
              <strong>Keyed HMAC-SHA256:</strong> Nomor HP, rekening bank, dan identitas pelapor di-hash satu arah
              di server sehingga daftar mentah tidak dipublikasikan.
            </li>
            <li>
              <strong>Status Netral:</strong> Entitas tanpa catatan selalu ditampilkan sebagai{' '}
              <em>“Belum ada laporan tercatat — tetap waspada”</em>, bukan vonis aman atau tuduhan hukum.
            </li>
            <li>
              <strong>Mekanisme Sanggahan:</strong> Pihak yang merasa datanya keliru dapat mengajukan peninjauan melalui{' '}
              <Link href="/sanggah" className="text-link">formulir sanggahan</Link>.
            </li>
          </ul>
        </section>
      </div>

      <section className="paper-card stack" aria-labelledby="comparison-heading">
        <h2 id="comparison-heading">4. Perbandingan Pendekatan Penilaian</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Aspek</th>
                <th>Pendekatan Transparan (SELIDIKI)</th>
                <th>Pendekatan Kotak Hitam Umum</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Penjelasan Skor</strong></td>
                <td>Rincian bobot dasar, isi pesan, laporan, dan lonjakan ditampilkan terbuka</td>
                <td>Hanya menampilkan label atau angka akhir tanpa rincian faktor</td>
              </tr>
              <tr>
                <td><strong>Pemisahan Sumber</strong></td>
                <td>Memisahkan jelas rilis resmi OJK Indonesia vs threat-intel global</td>
                <td>Sering mencampur semua sumber dalam satu angka agregat</td>
              </tr>
              <tr>
                <td><strong>Moderasi &amp; Sanggahan</strong></td>
                <td>Laporan baru ditahan di antrean PENDING; tersedia jalur sanggahan resmi</td>
                <td>Laporan langsung memengaruhi skor tanpa audit publik</td>
              </tr>
              <tr>
                <td><strong>Privasi Kontak</strong></td>
                <td>Tanpa unggah buku kontak; nomor di-hash keyed HMAC-SHA256</td>
                <td>Sering mengandalkan sinkronisasi daftar kontak perangkat pengguna</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="paper-card stack" aria-labelledby="metodologi-faq">
        <h2 id="metodologi-faq">Pertanyaan Umum Metodologi</h2>
        {METHODOLOGY_FAQS.map((item) => (
          <div key={item.question} className="divider stack">
            <h3>{item.question}</h3>
            <p className="muted">{item.answer}</p>
          </div>
        ))}
        <div className="form-actions divider">
          <Link href="/check" className="btn accent">Coba SELIDIKI Check</Link>
          <Link href="/radar" className="btn secondary">Lihat Radar Modus</Link>
          <Link href="/privacy" className="btn secondary">Kebijakan Privasi</Link>
        </div>
      </section>
    </div>
  );
}
