import { readPosts } from '@/lib/blog-api';
import { getSiteOrigin } from '@/lib/site-url';

export const dynamic = 'force-dynamic';

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function GET() {
  const origin = getSiteOrigin();
  const data = await readPosts(new URLSearchParams({ limit: '50', offset: '0' })).catch(() => null);
  const posts = data?.posts ?? [];
  const lastBuild = posts[0]?.published_at || posts[0]?.updated_at || new Date().toISOString();

  const itemsXml = posts
    .map((post) => {
      const link = `${origin}/blog/${post.slug}`;
      const pubDate = new Date(post.published_at || post.updated_at).toUTCString();
      return [
        '    <item>',
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        `      <description>${escapeXml(post.excerpt)}</description>`,
        `      <category>${escapeXml(post.category)}</category>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>SELIDIKI — Edukasi &amp; Panduan Anti-Penipuan Indonesia</title>',
    `    <link>${escapeXml(origin)}/blog</link>`,
    `    <atom:link href="${escapeXml(origin)}/feed.xml" rel="self" type="application/rss+xml" />`,
    '    <description>Panduan praktis memeriksa nomor, rekening, tautan phishing, file .APK, dan pinjol ilegal OJK di Indonesia.</description>',
    '    <language>id-ID</language>',
    `    <lastBuildDate>${escapeXml(new Date(lastBuild).toUTCString())}</lastBuildDate>`,
    itemsXml,
    '  </channel>',
    '</rss>',
  ].join('\n');

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
    },
  });
}
