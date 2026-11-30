import type { Metadata } from 'next';
import { Intake } from '@/components/intake';
export const metadata: Metadata = { title: 'Laporan Komunitas', alternates: { canonical: '/lapor' } };
export default function Page() {
  return <><header className="section-head"><p className="eyebrow">01 / Catatan komunitas</p><h1>Laporan Komunitas</h1><p>Laporan baru ditinjau terlebih dahulu. Pengiriman laporan tidak langsung menaikkan skor risiko.</p></header><Intake report /></>;
}