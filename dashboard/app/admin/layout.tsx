import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <><nav className="blog-actions" aria-label="Ruang kerja admin"><Link href="/admin">Moderasi</Link><Link href="/admin/blog">Blog &amp; Jadwal</Link></nav>{children}</>;
}