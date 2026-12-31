import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { LiveInfographics } from '@/components/live-infographics';
import { PwaInstallTrigger } from '@/components/pwa-install-banner';
import { QuickCheck } from '@/components/quick-check';
import { getBotLinks } from '@/lib/bot-links';
import type { PublicStats } from '@/lib/contracts';
import { readPublicStats } from '@/lib/proxy';
import {
  buildOrganizationSchema,
  buildWebApplicationSchema,
  buildWebsiteSchema,
  serializeJsonLd,
} from '@/lib/seo-schema';
import { getSiteOrigin } from '@/lib/site-url';
import './landing.css';

export const metadata: Metadata = {
  title: 'SELIDIKI — Pusat Cek Penipuan, Pinjol Ilegal OJK & Link Phishing Indonesia',
  description:
    'Cari link phishing, malware .APK, pinjol & investasi ilegal OJK Satgas PASTI, nomor HP, rekening bank, atau pindai chat mencurigakan dengan data live transparan.',
  alternates: { canonical: '/' },
};

async function loadPublicStats(): Promise<{ stats: PublicStats | null; live: boolean }> {
  try {
    const res = await readPublicStats();
    if (!res.ok) return { stats: null, live: false };
    const data = (await res.json()) as PublicStats;
    return { stats: data, live: true };
  } catch {
    return { stats: null, live: false };
  }
}

export default async function Home() {
  await connection();
  const merchant = process.env.SELIDIKI_SHOWCASE_SLUG?.trim();
  const showcase =
    merchant && merchant.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(merchant)
      ? merchant
      : 'contoh';
  const origin = getSiteOrigin();
  const [{ stats, live }, { telegramUrl, whatsappUrl }] = await Promise.all([
    loadPublicStats(),
    Promise.resolve(getBotLinks()),
  ]);

  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      buildOrganizationSchema(origin),
      buildWebsiteSchema(origin),
      buildWebApplicationSchema(origin),
    ],
  };

  return (
    <div className="landing">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
      <section className="landing-hero landing-hero-hub" aria-labelledby="landing-title">
        <div className="landing-intro">
          <p className="landing-kicker">
            <span /> Public Beta Gratis · Threat-Intel Publik &amp; OJK Satgas PASTI
          </p>
          <h1 id="landing-title">
            Pusat Pencarian &amp; Deteksi <em>Penipuan Digital Indonesia.</em>
          </h1>
          <p className="landing-lead">
            Satu kotak cari untuk memeriksa tautan phishing &amp; .APK, daftar entitas/pinjol ilegal OJK Satgas PASTI, nomor HP, rekening bank, hingga pesan chat — lewat ketik, tempel, atau suara <code>id-ID</code>.
          </p>

          <QuickCheck stats={stats} liveStatsReady={live} />

          <PwaInstallTrigger compact />

          {whatsappUrl && (
            <div className="wa-cta-bar">
              <a className="btn wa-cta-btn" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                Cek Langsung via WhatsApp (Gratis) ↗
              </a>
              <span className="landing-footnote">
                Forward chat, tautan, nomor HP, atau rekening langsung di WhatsApp (gratis).
              </span>
            </div>
          )}

          <p className="landing-footnote">
            <Link href="/check?mode=qris"><strong>Scan QR / QRIS (Lokal) ↗</strong></Link>{' '}
            <span aria-hidden>·</span> <Link href="/check?mode=pretransfer"><strong>Cek Pra-Transfer ↗</strong></Link>{' '}
            <span aria-hidden>·</span> <Link href="/verifikasi-penjual">Verified Seller Pilot ↗</Link>{' '}
            <span aria-hidden>·</span> <Link href="/pinjol-ilegal">Direktori OJK ↗</Link>{' '}
            <span aria-hidden>·</span> <Link href="/modus">Ensiklopedia Modus ↗</Link>{' '}
            <span aria-hidden>·</span> <Link href="/radar">Radar Modus ↗</Link>{' '}
            <span aria-hidden>·</span> <Link href="/privacy">Privasi UU PDP ↗</Link>
          </p>
        </div>
      </section>

      <LiveInfographics stats={stats} live={live} whatsappUrl={whatsappUrl} />

      <BotStrip telegramUrl={telegramUrl} whatsappUrl={whatsappUrl} />

      <section className="landing-section tracks" aria-labelledby="tracks-title">
        <p className="landing-kicker">02 / Ekosistem Anti-Scam SELIDIKI</p>
        <h2 id="tracks-title">Mulai Gratis Sesuai Kebutuhan</h2>
        <div className="track-grid">
          <article>
            <span className="track-index">01 / PUBLIK</span>
            <h3>Cek &amp; Radar Modus</h3>
            <p>
              Periksa tautan, nama pinjol/investasi, nomor HP, rekening, atau pesan chat dan pantau tren modus anonim.
            </p>
            <div className="track-links">
              <Link href="/check">Alat Cek Lanjutan ↗</Link>
              <Link href="/pinjol-ilegal">Direktori Pinjol Ilegal OJK ↗</Link>
              <Link href="/pinjol-legal">Direktori Pindar Berizin OJK ↗</Link>
              <Link href="/modus">Ensiklopedia Modus ↗</Link>
              <Link href="/blog">Artikel Edukasi ↗</Link>
              <Link href="/metodologi">Metodologi Skor ↗</Link>
              <Link href="/radar">Radar Modus ↗</Link>
              <Link href="/lapor">Buat Laporan ↗</Link>
            </div>
          </article>
          <article>
            <span className="track-index">02 / UMKM</span>
            <h3>Verified UMKM (Coming Soon)</h3>
            <p>
              Lencana profil toko membantu pembeli mencocokkan kanal pembayaran resmi. 100% gratis selama Public Beta.
            </p>
            <div className="track-links">
              <Link href={`/toko/${showcase}`}>
                {showcase === 'contoh' ? 'Lihat contoh lencana ↗' : 'Lihat toko terverifikasi ↗'}
              </Link>
              <Link href="/pricing">Daftar Tunggu ↗</Link>
            </div>
          </article>
          <article>
            <span className="track-index">03 / DEVELOPER</span>
            <h3>Dokumentasi &amp; Pilot API</h3>
            <p>
              Integrasikan sinyal risiko dan pencarian indikator ancaman ke aplikasi pembayaran atau layanan pelanggan Anda.
            </p>
            <div className="track-links">
              <Link href="/developers">Portal API ↗</Link>
              <Link href="/pricing">Daftar Pilot ↗</Link>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}
