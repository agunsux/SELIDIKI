const fs = require('node:fs');
const path = require('node:path');
const base = path.join(__dirname, '../seeds');
const dir = path.join(base, 'blog-editorial');
const doc = (file, index) => {
  const [meta, markdown, questions] = fs.readFileSync(path.join(dir, file), 'utf8').trim().split(/\r?\n---\r?\n/);
  const [slug, title, target_keyword, tags, seo_title, excerpt] = meta.split(/\r?\n/);
  const [category, audience_tag] = tags.split(' | ');
  const [, dos, donts] = markdown.split(/(?:### DO\r?\n|### DON'T\r?\n|## Cara Cek Cepat Pakai SELIDIKI)/);
  const items = (text) => [...text.matchAll(/^- (.+)$/gm)].map(([, item]) => item.trim());
  const date = new Date(Date.UTC(2026, 11, 7 + index * 7, 1)).toISOString();
  const faq = questions.split(/\r?\n/).map((line) => {
    const [question, answer] = line.split(' | ');
    return { question, answer };
  });
  return { slug, title, excerpt, content_markdown: markdown.replace(/\r\n/g, '\n'), category, audience_tag, target_keyword,
    seo_title, seo_description: excerpt, do_items: items(dos), dont_items: items(donts), faq,
    status: index ? 'scheduled' : 'published', scheduled_at: index ? date : null, published_at: index ? null : date };
};
const files = fs.readdirSync(dir).filter((file) => /^\d{2}\.md$/.test(file)).sort();
if (files.length !== 18 || files.some((file, index) => file !== `${String(index + 1).padStart(2, '0')}.md`)) {
  throw new Error('Paket editorial wajib berisi 01.md hingga 18.md.');
}
const articles = files.map(doc);
for (const { slug, content_markdown, do_items, dont_items, faq } of articles) {
  const words = content_markdown.replace(/\]\([^)]*\)/g, ']').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length || 0;
  console.log(`${words} ${slug}`);
  if (words < 800 || words > 1100 || do_items.length < 4 || dont_items.length < 4 || ![3, 4].includes(faq.length)
    || faq.some(({ question, answer }) => !question || !answer)) process.exitCode = 1;
}
if (!process.exitCode) fs.writeFileSync(path.join(base, 'blog_caturwulan_1.json'), `${JSON.stringify(articles, null, 2)}\n`);