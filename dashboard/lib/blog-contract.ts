export const blogCategories: Record<string, string> = {
  'do-and-dont': 'Do & Don’t', 'marketplace-escrow': 'Belanja & Rekber', 'modus-wa-apk': 'WhatsApp & Tautan',
  'pinjol-investasi': 'Pinjol & Investasi', 'edukasi-selidiki': 'Panduan SELIDIKI', 'langkah-darurat': 'Langkah Darurat',
};
export const categoryLabel = (key: string) => blogCategories[key] || key;
export const formatWib = (value?: string | null) => value ? `${new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric',
}).format(new Date(value))}, ${valueToWib(value).slice(11)} WIB` : '—';
export const valueToWib = (value: string) => new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0, 16);
export const wibToValue = (value: string) => value ? new Date(`${value}:00+07:00`).toISOString() : null;
export type Status = 'draft' | 'scheduled' | 'published' | 'archived';
export type Card = { id: number; slug: string; title: string; excerpt: string; category: string; audience_tag: string;
  reading_time_minutes: number; author_name: string; published_at: string | null; updated_at: string };
export type EditorialCard = Card & { status: Status; target_keyword: string; scheduled_at: string | null };
export type EditorialFields = Pick<EditorialCard, 'slug' | 'title' | 'excerpt' | 'category' | 'audience_tag' | 'target_keyword' | 'status' | 'scheduled_at' | 'author_name'> & {
  content_markdown: string; seo_title: string; seo_description: string; do_items: string[]; dont_items: string[];
  faq: { question: string; answer: string }[];
};
export type BlogPost = Card & Omit<EditorialFields, 'status' | 'scheduled_at'>;
export type AdminList = { posts: EditorialCard[]; hasMore: boolean; counts: Record<Status | 'total', number>;
  nextScheduled: { id: number; title: string; scheduled_at: string } | null };