import { Fragment } from 'react';
import Link from 'next/link';
import { categoryLabel, formatWib, type EditorialFields } from '@/lib/blog-contract';

// Intentionally restricted Markdown. Every unmatched character is React text, never HTML.
function inline(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^()\s]+\))/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    const match = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (match) {
      const [, label, href] = match;
      if (/^\/(?!\/)[a-zA-Z0-9/_-]*$/.test(href)) return <Link key={i} href={href}>{label}</Link>;
      try {
        const url = new URL(href);
        if (url.protocol === 'https:' && !url.username && !url.password) return <a key={i} href={url.href} rel="noopener noreferrer">{label}</a>;
      } catch { /* Render unsupported links as text. */ }
      return <Fragment key={i}>{label}</Fragment>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function SafeMarkdown({ value }: { value: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = value.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length;) {
    const start = i;
    const line = lines[i++].trim();
    if (!line) continue;
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push(heading[1].length <= 2 ? <h2 key={start}>{inline(heading[2])}</h2> : <h3 key={start}>{inline(heading[2])}</h3>);
      continue;
    }
    const list = /^[-*]\s+/.test(line) ? /^[-*]\s+/ : /^\d+\.\s+/.test(line) ? /^\d+\.\s+/ : null;
    if (list) {
      const items = [line];
      while (i < lines.length && list.test(lines[i].trim())) items.push(lines[i++].trim());
      const Tag = list.source.startsWith('^\\d') ? 'ol' : 'ul';
      blocks.push(<Tag key={start}>{items.map((item, idx) => <li key={idx}>{inline(item.replace(list, ''))}</li>)}</Tag>);
    } else if (line.startsWith('> ')) blocks.push(<blockquote key={start}>{inline(line.slice(2))}</blockquote>);
    else {
      const prose = [line];
      while (i < lines.length && lines[i].trim() && !/^\s*(?:#{1,6}\s|[-*]\s|\d+\.\s|>\s)/.test(lines[i])) prose.push(lines[i++].trim());
      blocks.push(<p key={start}>{inline(prose.join(' '))}</p>);
    }
  }
  return <div className="blog-prose">{blocks}</div>;
}

type ArticleFields = Omit<EditorialFields, 'status' | 'scheduled_at'> & { published_at?: string | null; reading_time_minutes?: number };
export function BlogArticle({ post, canonical }: { post: ArticleFields; canonical?: string }) {
  return <article className="blog-article">
    <header className="blog-masthead">
      <p className="eyebrow">{categoryLabel(post.category)} / {post.audience_tag}</p>
      <h1>{post.title}</h1><p>{post.excerpt}</p>
      <small>{post.author_name}{post.published_at && ` · ${formatWib(post.published_at)}`}{post.reading_time_minutes && ` · ${post.reading_time_minutes} menit baca`}</small>
    </header>
    <div className="blog-guides">
      <section><h2>Yang perlu dilakukan</h2><ul>{post.do_items.map((item, i) => <li key={i}>{item}</li>)}</ul></section>
      <section><h2>Yang perlu dihindari</h2><ul>{post.dont_items.map((item, i) => <li key={i}>{item}</li>)}</ul></section>
    </div>
    <SafeMarkdown value={post.content_markdown} />
    {!!post.faq.length && <section className="blog-faq"><h2>Pertanyaan umum</h2>{post.faq.map((item, i) => <details key={i}><summary>{item.question}</summary><p>{item.answer}</p></details>)}</section>}
    {canonical && <aside className="blog-cta"><h2>Ragu dengan link, rekening, atau nomor?</h2><p>Cek gratis di SELIDIKI sebelum transfer.</p>
      <div className="blog-actions"><Link className="btn" href="/check">Cek sekarang</Link><Link href="/lapor">Kirim laporan</Link>
        <a href={`https://wa.me/?text=${encodeURIComponent(`${post.title}\n${canonical}`)}`}>Bagikan ke WhatsApp</a></div>
    </aside>}
  </article>;
}