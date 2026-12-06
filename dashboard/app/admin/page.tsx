import type { Metadata } from 'next';
import { Moderation } from '@/components/moderation';
import { BlogLogin } from '@/components/blog-editor';
import { WhatsAppMonitor } from '@/components/whatsapp-monitor';
import { hasAdminSession } from '@/lib/admin-session';
export const metadata: Metadata = { title: 'Panel Moderasi', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function Page() {
  const authenticated = await hasAdminSession();
  return <><header className="section-head"><p className="eyebrow">Ruang kerja / Akses internal</p><h1>Panel Moderasi</h1><p>Tinjau laporan, selesaikan sanggahan, dan daftarkan kanal resmi usaha.</p></header>
    {authenticated ? <WhatsAppMonitor /> : <BlogLogin title="Masuk ke WhatsApp Bot Monitor" />}
    <Moderation /></>;
}