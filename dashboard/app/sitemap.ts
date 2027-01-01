import type { MetadataRoute } from 'next';
import { readSitemap } from '@/lib/blog-api';
import { modusCatalog } from '@/lib/modus-catalog';
import { readOjkDirectory } from '@/lib/ojk-api';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getSiteOrigin();

  const coreRoutes: MetadataRoute.Sitemap = [
    { url: `${origin}`, changeFrequency: 'daily', priority: 1.0 },
    { url: `${origin}/check`, changeFrequency: 'daily', priority: 0.95 },
    { url: `${origin}/laporan-terbaru`, changeFrequency: 'daily', priority: 0.95 },
    { url: `${origin}/pinjol-ilegal`, changeFrequency: 'daily', priority: 0.95 },
    { url: `${origin}/pinjol-legal`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${origin}/modus`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${origin}/radar`, changeFrequency: 'daily', priority: 0.85 },
    { url: `${origin}/metodologi`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${origin}/blog`, changeFrequency: 'weekly', priority: 0.85 },
    { url: `${origin}/lapor`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${origin}/sanggah`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${origin}/pricing`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${origin}/verify`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${origin}/verifikasi-penjual`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${origin}/developers`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${origin}/privacy`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${origin}/hapus-akun`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${origin}/syarat`, changeFrequency: 'monthly', priority: 0.5 },
  ];

  const modusRoutes: MetadataRoute.Sitemap = modusCatalog.map((item) => ({
    url: `${origin}/modus/${item.slug}`,
    lastModified: new Date(item.updatedAt),
    changeFrequency: 'monthly',
    priority: 0.85,
  }));

  const [ojkData, blogData] = await Promise.all([
    readOjkDirectory({ limit: 500 }),
    readSitemap().catch(() => null),
  ]);

  const ojkRoutes: MetadataRoute.Sitemap = (ojkData?.items ?? []).map((item) => ({
    url: `${origin}/pinjol-ilegal/${item.slug}`,
    changeFrequency: 'weekly',
    priority: 0.8,
  }));

  const blogRoutes: MetadataRoute.Sitemap = (blogData?.posts ?? []).map((post) => ({
    url: `${origin}/blog/${post.slug}`,
    lastModified: new Date(
      Math.max(Date.parse(post.updated_at), Date.parse(post.published_at || post.updated_at))
    ),
    changeFrequency: 'monthly',
    priority: 0.8,
  }));

  return [...coreRoutes, ...modusRoutes, ...ojkRoutes, ...blogRoutes];
}
