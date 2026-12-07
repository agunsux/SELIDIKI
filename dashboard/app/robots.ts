import type { MetadataRoute } from 'next';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

const PRIVATE_PATHS = ['/admin', '/api/', '/login', '/signup', '/account'];

export default function robots(): MetadataRoute.Robots {
  const origin = getSiteOrigin();
  const allowedCrawlers = [
    'Googlebot',
    'Bingbot',
    'OAI-SearchBot',
    'ChatGPT-User',
    'GPTBot',
    'Google-Extended',
    'PerplexityBot',
    'ClaudeBot',
    '*',
  ];

  return {
    rules: allowedCrawlers.map((userAgent) => ({
      userAgent,
      allow: '/',
      disallow: PRIVATE_PATHS,
    })),
    sitemap: `${origin}/sitemap.xml`,
  };
}
