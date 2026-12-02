import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { InterestForm } from '@/components/interest-form';
import { QuickCheck } from '@/components/quick-check';
import { getBotLinks } from '@/lib/bot-links';
import './landing.css';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function Home() {
  await connection();
  const contact = process.env.SELIDIKI_INTEREST_EMAIL?.trim();
  const inbox = contact && /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(contact) ? contact : undefined;
  const merchant = process.env.SELIDIKI_SHOWCASE_SLUG?.trim();
  const showcase = merchant && merchant.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(merchant) ? merchant : 'contoh';
  const { telegramUrl, whatsappUrl } = getBotLinks();

  return <div className="landing">
    <section className="landing-hero" aria-labelledby="landing-title">
      <div className="landing-intro">
        <p className="landing-kicker"><span /> Jeda sebelum transfer</p>
        <h1 id="landing-title">Selidiki Sebelum Transaksi. <em>Aman Terpercaya.</em></h1>
        <p className="landing-lead">Cek pesan phishing atau permintaan OTP, nomor telepon, dan rekening bank sebelum transfer. Kenali tanda risiko sebelum uang atau data Anda berpindah tangan.</p>
        <QuickCheck />
        <p className="landing-footnote">Cek gratis di web <span aria-hidden>·</span> Tanpa unggah kontak <span aria-hidden>·</span> <a href="#android">Android Beta ↗</a></p>
      </div>
      <aside className="signal-panel" aria-label="Ilustrasi hasil pemeriksaan">
        <div className="signal-top"><span>SELIDIKI / SIGNAL</span><span>01 — ILUSTRASI</span></div>
        <div className="signal-instrument"><div className="signal-score"><small>SKOR RISIKO</small><strong>68<span>/100</span></strong></div></div>
        <div className="signal-row"><span>Lonjakan laporan</span><strong>↑ Meningkat</strong></div>
        <div className="signal-row"><span>Keyakinan komunitas</span><strong>Sedang</strong></div>
        <p>Contoh tampilan, bukan hasil pemeriksaan nyata.</p>
      </aside>
    </section>
    <BotStrip telegramUrl={telegramUrl} whatsappUrl={whatsappUrl} />
    <section className="landing-section difference" aria-labelledby="difference-title">
      <div><p className="landing-kicker">01 / Dasar penilaian</p><h2 id="difference-title">Mengapa SELIDIKI Berbeda</h2><p>Label caller ID saja tidak menjelaskan mengapa sebuah nomor perlu diwaspadai. SELIDIKI menunjukkan sinyal di balik skor agar Anda tahu apa yang perlu dicek lagi.</p></div>
      <dl className="signal-list">
        <div><dt>Skor risiko</dt><dd>Lihat rincian faktor yang menyumbang pada skor, bukan sekadar label.</dd></div>
        <div><dt>Peringatan lonjakan</dt><dd>Velocity alert menunjukkan perubahan jumlah laporan dalam waktu singkat.</dd></div>
        <div><dt>Keyakinan komunitas</dt><dd>Pahami dukungan laporan, termasuk keragaman pelapor, tanpa menganggap skor sebagai kepastian.</dd></div>
        <div><dt>Privasi sejak awal</dt><dd>Tanpa unggah buku kontak. Hanya periksa nomor, rekening, atau cuplikan pesan yang Anda pilih. <Link href="/privasi">Pelajari privasi</Link>.</dd></div>
      </dl>
    </section>
    <section className="landing-section tracks" aria-labelledby="tracks-title">
      <p className="landing-kicker">02 / Ekosistem SELIDIKI</p><h2 id="tracks-title">Pilih yang sesuai dengan kebutuhan Anda</h2>
      <div className="track-grid">
        <article><span className="track-index">01 / RITEL</span><h3>Konsumen Ritel</h3><p>Cek pesan, nomor, dan rekening sebelum membayar. Cek dan laporkan dugaan penipuan gratis.</p><div className="track-links"><Link href="/check">Mulai cek ↗</Link><Link href="/lapor">Buat laporan ↗</Link></div></article>
        <article><span className="track-index">02 / MERCHANT</span><h3>UMKM &amp; Toko Online</h3><p>Merchant Trust-Badge membantu pembeli mencocokkan identitas usaha dan kanal pembayaran resmi. Lencana bukan jaminan transaksi.</p><div className="track-links"><Link href={`/toko/${showcase}`}>{showcase === 'contoh' ? 'Lihat contoh lencana ↗' : 'Lihat toko terverifikasi ↗'}</Link></div></article>
        <article><span className="track-index">03 / KEMITRAAN</span><h3>Mitra B2B Bank &amp; Fintech</h3><p>Integrasikan API deteksi penipuan real-time untuk meninjau sinyal risiko saat transaksi diproses.</p><div className="track-links"><a href="#demo">Minta demo API ↗</a></div></article>
      </div>
    </section>
    <section className="landing-section demo-section" id="demo" aria-labelledby="demo-title">
      <div><p className="landing-kicker">03 / Integrasi B2B</p><h2 id="demo-title">Diskusikan kebutuhan deteksi tim Anda</h2><p>Ceritakan proses pemeriksaan yang ingin Anda perkuat. Jangan sertakan data nasabah, kredensial, atau contoh transaksi asli.</p></div>
      <InterestForm kind="demo" inbox={inbox} />
    </section>
    <section className="landing-section beta-section" id="android" aria-labelledby="beta-title">
      <div><p className="landing-kicker">04 / Android Beta</p><h2 id="beta-title">Cek lebih praktis dari ponsel</h2><p>Daftar untuk mendapat kabar saat akses Android Beta tersedia. Anda tetap bisa mulai cek lewat web sekarang.</p><Link href="/check">Buka SELIDIKI Check ↗</Link></div>
      <InterestForm kind="beta" inbox={inbox} />
    </section>
  </div>;
}