import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { AuthNav } from '@/components/auth-nav';
import { PwaInstallBanner } from '@/components/pwa-install-banner';
import { getSiteUrl } from '@/lib/site-url';
import './globals.css';
import './blog.css';

const brandTitle = 'SELIDIKI — Pusat Cek Penipuan, Pinjol Ilegal OJK & Link Phishing Indonesia';
const description =
  'Cek nomor HP, rekening bank, link phishing, file .APK, dan daftar pinjol atau investasi ilegal OJK Satgas PASTI sebelum bertransaksi.';
export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: getSiteUrl(),
    title: { default: brandTitle, template: '%s · SELIDIKI' },
    description,
    appleWebApp: { capable: true, title: 'Selidiki' },
    icons: { icon: '/icon.svg', apple: { url: '/icons/apple-touch-icon.png', sizes: '180x180' } },
    alternates: {
      types: {
        'application/rss+xml': '/feed.xml',
      },
    },
    openGraph: {
      type: 'website',
      locale: 'id_ID',
      siteName: 'SELIDIKI',
      title: brandTitle,
      description,
    },
    twitter: {
      card: 'summary_large_image',
      title: brandTitle,
      description,
    },
  };
}
export const viewport: Viewport = { themeColor: '#12342d' };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>
    <a className="skip" href="#isi">Langsung ke isi</a>
    <header className="site-head"><div className="shell head-inner">
      <Link href="/" className="brand" aria-label="SELIDIKI, beranda"><span className="brand-icon" aria-hidden>✓</span><strong>SELIDIKI<span> / CHECK</span></strong></Link>
      <nav aria-label="Navigasi utama"><Link href="/">Beranda</Link><Link href="/check">Cek</Link><Link href="/laporan-terbaru">Laporan Terbaru</Link><Link href="/pinjol-ilegal">Pinjol Ilegal</Link><Link href="/radar">Radar</Link><Link href="/modus">Modus</Link><Link href="/blog">Edukasi</Link><Link href="/lapor">Lapor</Link><AuthNav /></nav>
    </div></header>
    <main id="isi" className="shell main-shell">{children}</main>
    <footer className="shell footer"><span>SELIDIKI / CEK SEBELUM PERCAYA</span><nav aria-label="Navigasi kaki halaman"><Link href="/">Beranda</Link><Link href="/check">Cek</Link><Link href="/laporan-terbaru">Laporan Terbaru</Link><Link href="/pinjol-ilegal">Pinjol Ilegal OJK</Link><Link href="/pinjol-legal">Pindar Berizin</Link><Link href="/radar">Radar Modus</Link><Link href="/modus">Modus</Link><Link href="/metodologi">Metodologi</Link><Link href="/blog">Blog / Edukasi</Link><Link href="/pricing">Harga Beta</Link><Link href="/sanggah">Sanggah</Link><Link href="/developers">Portal API</Link><Link href="/privacy">Kebijakan Privasi</Link><Link href="/syarat">Syarat &amp; Ketentuan</Link><Link href="/admin" prefetch={false}>Panel Moderasi</Link></nav></footer>
    <div className="shell"><Link className="text-link" href="/hapus-akun">Hapus Akun SELIDIKI</Link></div>
    <PwaInstallBanner />
  </body></html>;
}