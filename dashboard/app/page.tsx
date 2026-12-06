import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { QuickCheck } from '@/components/quick-check';
import { getBotLinks } from '@/lib/bot-links';
import './landing.css';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function Home() {
  await connection();
  const merchant = process.env.SELIDIKI_SHOWCASE_SLUG?.trim();
  const showcase = merchant && merchant.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(merchant) ? merchant : 'contoh';
  const { telegramUrl, whatsappUrl } = getBotLinks();

  return (
    <div className="landing">
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-intro">
          <p className="landing-kicker"><span /> Public Beta Gratis · Jeda Sebelum Transfer</p>
          <h1 id="landing-title">Selidiki Sebelum Transaksi. <em>Cek Sebelum Percaya.</em></h1>
          <p className="landing-lead">
            Bicara langsung (Suara <code>id-ID</code> di browser) atau tempel chat mencurigakan, tautan, nomor HP, dan rekening bank untuk melihat indikasi risiko berbasis aturan lokal &amp; laporan komunitas.
          </p>
          <QuickCheck />

          {whatsappUrl && (
            <div className="wa-cta-bar">
              <a className="btn wa-cta-btn" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                Cek Cepat via WhatsApp Bot ↗
              </a>
              <span className="landing-footnote">Forward teks chat, nomor HP, atau rekening langsung di WhatsApp (gratis).</span>
            </div>
          )}

          <p className="landing-footnote">
            100% Gratis Public Beta <span aria-hidden>·</span> Tanpa unggah kontak <span aria-hidden>·</span>{' '}
            <Link href="/radar">Radar Modus ↗</Link> <span aria-hidden>·</span>{' '}
            <Link href="/pricing">Paket Pro &amp; UMKM (Coming Soon) ↗</Link> <span aria-hidden>·</span>{' '}
            <Link href="/privacy">Privasi UU PDP ↗</Link>
          </p>
        </div>

        <aside className="signal-panel" aria-label="Ilustrasi hasil pemeriksaan">
          <div className="signal-top"><span>SELIDIKI / SIGNAL</span><span>01 — ILUSTRASI</span></div>
          <div className="signal-instrument">
            <div className="signal-score">
              <small>SKOR RISIKO</small>
              <strong>68<span>/100</span></strong>
            </div>
          </div>
          <div className="signal-row"><span>Mesin analisis</span><strong>Aturan Lokal (Rp 0 AI)</strong></div>
          <div className="signal-row"><span>Audio suara (id-ID)</span><strong>Diproses di browser</strong></div>
          <div className="signal-row"><span>Status tanpa laporan</span><strong>Tetap waspada</strong></div>
          <p>Contoh tampilan, bukan hasil pemeriksaan nyata dan bukan jaminan keamanan transaksi.</p>
        </aside>
      </section>

      <BotStrip telegramUrl={telegramUrl} whatsappUrl={whatsappUrl} />

      <section className="landing-section difference" aria-labelledby="difference-title">
        <div>
          <p className="landing-kicker">01 / Dasar penilaian</p>
          <h2 id="difference-title">Indikasi Risiko yang Transparan</h2>
          <p>
            SELIDIKI tidak sekadar memberi label. Anda melihat rincian pola pesan, laporan terverifikasi, lonjakan aktivitas, dan jalur sanggahan agar keputusan transaksi tetap berada di tangan Anda.
          </p>
        </div>
        <dl className="signal-list">
          <div><dt>Suara &amp; Teks di Browser</dt><dd>Input suara <code>id-ID</code> memakai Web Speech API bawaan browser — audio mentah tidak pernah diunggah ke server atau AI pihak ketiga.</dd></div>
          <div><dt>Mesin Aturan Lokal</dt><dd>Deteksi pola APK, OTP, phishing, dan desakan DP dijalankan 100% lokal di server SELIDIKI dengan basis data SQLite WAL yang ringan.</dd></div>
          <div><dt>Status Netral &amp; Adil</dt><dd>Entitas tanpa laporan selalu ditandai <em>Belum ada laporan tercatat — tetap waspada</em>. Pemilik nomor/rekening berhak mengajukan <Link href="/sanggah">sanggahan</Link>.</dd></div>
          <div><dt>Privasi UU PDP</dt><dd>Tanpa unggah kontak. Nomor dan rekening dicocokkan melalui hash HMAC-SHA256. <Link href="/privacy">Baca Kebijakan Privasi</Link>.</dd></div>
        </dl>
      </section>

      <section className="landing-section tracks" aria-labelledby="tracks-title">
        <p className="landing-kicker">02 / Ekosistem Public Beta</p>
        <h2 id="tracks-title">Mulai Gratis Sesuai Kebutuhan</h2>
        <div className="track-grid">
          <article>
            <span className="track-index">01 / PUBLIK</span>
            <h3>Cek &amp; Radar Modus</h3>
            <p>Periksa nomor, rekening, tautan, atau pesan chat dan pantau tren modus anonim di Radar Modus.</p>
            <div className="track-links">
              <Link href="/check">Buka Alat Cek ↗</Link>
              <Link href="/radar">Radar Modus ↗</Link>
              <Link href="/lapor">Buat Laporan ↗</Link>
            </div>
          </article>
          <article>
            <span className="track-index">02 / UMKM</span>
            <h3>Verified UMKM (Coming Soon)</h3>
            <p>Lencana profil toko membantu pembeli mencocokkan kanal pembayaran resmi. 100% gratis selama Public Beta.</p>
            <div className="track-links">
              <Link href={`/toko/${showcase}`}>{showcase === 'contoh' ? 'Lihat contoh lencana ↗' : 'Lihat toko terverifikasi ↗'}</Link>
              <Link href="/pricing">Daftar Tunggu ↗</Link>
            </div>
          </article>
          <article>
            <span className="track-index">03 / DEVELOPER</span>
            <h3>Dokumentasi &amp; Pilot API</h3>
            <p>Pelajari spesifikasi OpenAPI untuk integrasi sinyal risiko pada sistem transaksi dan layanan pelanggan.</p>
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
