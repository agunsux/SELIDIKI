import 'server-only';
import { cache } from 'react';
import { internalApiKey, slugPattern } from './proxy';
import type { BlogPost, Card } from './blog-contract';

export async function blogApi(path: string, init?: RequestInit, admin = false) {
  const base = new URL(process.env.SELIDIKI_API_BASE_URL?.trim() || 'http://127.0.0.1:3004');
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('Invalid API origin');
  const headers = new Headers(init?.headers);
  const key = internalApiKey();
  if (admin) {
    if (!key) throw new Error('Admin API unavailable');
    headers.set('x-internal-api-key', key);
  } else if (key && (!init?.method || init.method === 'GET')) {
    headers.set('x-internal-api-key', key);
  }
  return fetch(new URL(`/api/v1/${path}`, base), { ...init, headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(3500) });
}

async function get<T>(path: string): Promise<T | null> {
  const res = await blogApi(path);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Blog API unavailable');
  return res.json();
}

export const readPost = cache((slug: string) => slug.length <= 130 && slugPattern.test(slug) ? get<BlogPost>(`blog/${slug}`) : Promise.resolve(null));
export const readPosts = (query: URLSearchParams) => get<{ posts: Card[]; hasMore: boolean }>(`blog?${query}`);
export const readSitemap = () => get<{ posts: Pick<Card, 'slug' | 'updated_at' | 'published_at'>[] }>('blog-sitemap');