import type { Metadata } from 'next';
import Link from 'next/link';
import { readPosts } from '@/lib/blog-api';
import { blogCategories, categoryLabel, formatWib } from '@/lib/blog-contract';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Panduan & Edukasi Anti-Penipuan Indonesia',
  description: 'Kenali modus penipuan digital dan pelajari langkah praktis sebelum klik, instal, atau transfer.', alternates: { canonical: '/blog' } };

type Search = Record<string, string | string[] | undefined>;
export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const input = await searchParams;
  const q = typeof input.q === 'string' ? input.q.trim().slice(0, 160) : '';
  const category = typeof input.category === 'string' && Object.hasOwn(blogCategories, input.category) ? input.category : '';
  const offset = typeof input.offset === 'string' && /^\d{1,5}$/.test(input.offset) ? Number(input.offset) : 0;
  const pageSize = 12;
  const base = new URLSearchParams({ ...(q ? { q } : {}), ...(category ? { category } : {}) });
  const data = await readPosts(new URLSearchParams({ ...Object.fromEntries(base), offset: String(offset), limit: String(pageSize) })).catch(() => null);
  const pageLink = (value: number) => `/blog?${new URLSearchParams({ ...Object.fromEntries(base), offset: String(value) })}`;
  return <>
    <header className="blog-masthead"><p className="eyebrow">SELIDIKI / Buletin kewaspadaan digital</p>
      <h1>Panduan &amp; Edukasi Anti-Penipuan Indonesia</h1><p>Berhenti sejenak sebelum klik, instal, atau transfer. Baca panduan yang bisa langsung dipakai dan dibagikan ke keluarga.</p>
    </header>
    <form action="/blog" className="blog-toolbar">
      <label>Cari panduan<input name="q" type="search" placeholder="Contoh: rekening, paket, OTP" defaultValue={q} maxLength={160} /></label>
      <label>Kategori<select name="category" defaultValue={category}><option value="">Semua kategori</option>{Object.entries(blogCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <button className="btn">Cari artikel</button>{(q || category) && <Link href="/blog">Hapus filter</Link>}
    </form>
    {!data ? <p role="status">Daftar artikel sedang tidak tersedia. Silakan muat ulang halaman.</p>
      : !data.posts.length ? <p>Tidak ada artikel yang cocok. Coba gunakan kata kunci lain.</p>
        : <div className="blog-grid">{data.posts.map((post) => <article key={post.id} className="blog-tile">
          <p className="eyebrow">{categoryLabel(post.category)} · {post.reading_time_minutes} menit</p>
          <h2><Link href={`/blog/${post.slug}`}>{post.title}</Link></h2><p>{post.excerpt}</p>
          <small>{formatWib(post.published_at)}</small>
        </article>)}</div>}
    <nav className="blog-actions" aria-label="Halaman artikel">{offset > 0 && <Link href={pageLink(Math.max(0, offset - pageSize))}>← Artikel sebelumnya</Link>}
      {data?.hasMore && <Link href={pageLink(offset + pageSize)}>Artikel berikutnya →</Link>}</nav>
  </>;
}