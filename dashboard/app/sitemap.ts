import type { MetadataRoute } from 'next';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getSiteOrigin();
  return ['', '/check', '/radar', '/pricing', '/lapor', '/sanggah', '/modus', '/developers', '/privacy', '/privasi', '/syarat'].map((route) => ({
    url: `${origin}${route}`,
  }));
}
