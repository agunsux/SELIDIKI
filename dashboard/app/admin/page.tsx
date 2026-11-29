import type { Metadata } from 'next';
import { Moderation } from '@/components/moderation';
export const metadata: Metadata = { title: 'Panel Moderasi', robots: { index: false, follow: false } };
export default function Page() {
  return <><header className="section-head"><p className="eyebrow">Ruang kerja / Akses internal</p><h1>Panel Moderasi</h1><p>Tinjau laporan, selesaikan sanggahan, dan daftarkan kanal resmi usaha.</p></header><Moderation /></>;
}