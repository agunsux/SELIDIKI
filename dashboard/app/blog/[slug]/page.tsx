import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BlogArticle } from '@/components/blog-article';
import { readPost } from '@/lib/blog-api';
import { getSiteOrigin } from '@/lib/site-url';
import { getBotLinks } from '@/lib/bot-links';
import { BotStrip } from '@/components/bot-strip';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await readPost((await params).slug);
  if (!post) return { robots: { index: false, follow: false } };
  const canonical = `${getSiteOrigin()}/blog/${post.slug}`;
  return { title: post.seo_title, description: post.seo_description, alternates: { canonical },
    openGraph: { type: 'article', locale: 'id_ID', siteName: 'SELIDIKI', url: canonical, title: post.seo_title,
      description: post.seo_description, publishedTime: post.published_at ?? undefined, modifiedTime: post.updated_at, authors: [post.author_name] } };
}

export default async function Page({ params }: Props) {
  const post = await readPost((await params).slug);
  if (!post) notFound();
  const origin = getSiteOrigin();
  const canonical = `${origin}/blog/${post.slug}`;
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Article', '@id': `${canonical}#article`, mainEntityOfPage: canonical, headline: post.title, description: post.excerpt,
      datePublished: post.published_at, dateModified: post.updated_at, inLanguage: 'id-ID', keywords: post.target_keyword,
      author: { '@type': 'Organization', name: post.author_name }, publisher: { '@type': 'Organization', name: 'SELIDIKI', url: origin } },
    ...(post.faq.length ? [{ '@type': 'FAQPage', mainEntity: post.faq.map(({ question, answer }) => ({ '@type': 'Question', name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer } })) }] : []),
    { '@type': 'BreadcrumbList', itemListElement: [[origin, 'Beranda'], [`${origin}/blog`, 'Edukasi'], [canonical, post.title]].map(([item, name], i) => ({
      '@type': 'ListItem', position: i + 1, item, name,
    })) },
  ] };
  return <><nav className="blog-actions" aria-label="Jejak navigasi"><Link href="/blog">← Semua panduan</Link></nav>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
    <BlogArticle post={post} canonical={canonical} />
    <BotStrip whatsappUrl={getBotLinks().whatsappUrl} />
  </>;
}