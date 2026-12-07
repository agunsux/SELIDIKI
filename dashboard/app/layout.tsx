import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { AuthNav } from '@/components/auth-nav';
import { Pwa } from '@/components/pwa';
import { getSiteUrl } from '@/lib/site-url';
import './globals.css';
import './blog.css';

const description = 'Cek nomor dan rekening, pindai pesan, dan kenali indikasi risiko sebelum bertransaksi.';
export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: getSiteUrl(),
    title: { default: 'SELIDIKI Check — Cek sebelum percaya', template: '%s · SELIDIKI Check' },
    description,
    manifest: '/manifest.json',
    icons: { icon: '/icon.svg', apple: '/icon-192.png' },
    openGraph: { type: 'website', locale: 'id_ID', siteName: 'SELIDIKI Check', title: 'SELIDIKI Check — Cek sebelum percaya', description },
  };
}
export const viewport: Viewport = { themeColor: '#12342d' };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>
    <a className="skip" href="#isi">Langsung ke isi</a>
    <header className="site-head"><div className="shell head-inner">
      <Link href="/" className="brand" aria-label="SELIDIKI Check, beranda"><span className="brand-icon" aria-hidden>✓</span><strong>SELIDIKI<span> / CHECK</span></strong></Link>
      <nav aria-label="Navigasi utama"><Link href="/">Beranda</Link><Link href="/check">Cek</Link><Link href="/radar">Radar</Link><Link href="/modus">Modus</Link><Link href="/blog">Edukasi</Link><Link href="/lapor">Lapor</Link><Link href="/pricing">Beta Gratis</Link><AuthNav /></nav>
    </div></header>
    <main id="isi" className="shell main-shell">{children}</main>
    <footer className="shell footer"><span>SELIDIKI / CEK SEBELUM PERCAYA</span><nav aria-label="Navigasi kaki halaman"><Link href="/">Beranda</Link><Link href="/check">Cek</Link><Link href="/radar">Radar Modus</Link><Link href="/modus">Modus</Link><Link href="/blog">Blog / Edukasi</Link><Link href="/pricing">Harga Beta</Link><Link href="/sanggah">Sanggah</Link><Link href="/developers">Portal API</Link><Link href="/privacy">Kebijakan Privasi</Link><Link href="/syarat">Syarat &amp; Ketentuan</Link><Link href="/admin" prefetch={false}>Panel Moderasi</Link></nav></footer>
    <Pwa />
  </body></html>;
}