import type { Metadata } from 'next';
import { Intake } from '@/components/intake';
export const metadata: Metadata = { title: 'Sanggahan & Koreksi Data', alternates: { canonical: '/sanggah' } };
export default function Page() {
  return <><header className="section-head"><p className="eyebrow">02 / Hak atas data</p><h1>Sanggahan &amp; Koreksi Data</h1><p>Minta peninjauan, koreksi, atau penghapusan catatan yang berkaitan dengan nomor atau rekening Anda.</p></header><Intake report={false} /></>;
}