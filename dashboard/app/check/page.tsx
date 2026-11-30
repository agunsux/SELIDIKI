import type { Metadata } from 'next';
import { CheckDesk } from '@/components/check-desk';

export const metadata: Metadata = { title: 'Cek Nomor, Rekening & Pesan', alternates: { canonical: '/check' } };

export default function Page() {
  return <>
    <section className="hero"><p className="eyebrow">Meja cek publik · Indonesia</p><h1>Cek sebelum percaya.</h1><p>Periksa nomor, rekening, atau isi pesan. Pahami tanda risikonya sebelum mengirim uang atau membagikan data.</p></section>
    <CheckDesk />
  </>;
}