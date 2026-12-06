import type { Metadata } from 'next';
import { hasAdminSession } from '@/lib/admin-session';
import { BlogEditor, BlogLogin } from '@/components/blog-editor';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Blog & Jadwal · Ruang redaksi', robots: { index: false, follow: false } };

export default async function Page() {
  const authenticated = await hasAdminSession();
  return <><header className="blog-masthead"><p className="eyebrow">SELIDIKI / Ruang redaksi</p><h1>Blog &amp; Jadwal</h1><p>Siapkan, pratinjau, dan jadwalkan panduan anti-penipuan. Semua waktu editorial ditampilkan dalam WIB.</p></header>
    {authenticated ? <BlogEditor /> : <BlogLogin />}</>;
}