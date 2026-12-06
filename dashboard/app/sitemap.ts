import type { MetadataRoute } from 'next';
import { getSiteOrigin } from '@/lib/site-url';
import { readSitemap } from '@/lib/blog-api';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getSiteOrigin();
  const routes: MetadataRoute.Sitemap = ['', '/check', '/radar', '/pricing', '/lapor', '/sanggah', '/modus', '/developers', '/privacy', '/privasi', '/syarat', '/blog'].map((route) => ({
    url: `${origin}${route}`,
  }));
  const data = await readSitemap().catch(() => null);
  return [...routes, ...(data?.posts ?? []).map((post) => ({ url: `${origin}/blog/${post.slug}`,
    lastModified: new Date(Math.max(Date.parse(post.updated_at), Date.parse(post.published_at || post.updated_at))) }))];
}
