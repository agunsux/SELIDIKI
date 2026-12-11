import type { Metadata } from 'next';
import Link from 'next/link';
import { SellerApplication } from '@/components/seller-application';

export const metadata: Metadata = { title: 'Ajukan Verifikasi Penjual', description: 'Ajukan verifikasi identitas usaha dan kanal resmi SELIDIKI tanpa unggah KTP.', alternates: { canonical: '/verify' } };

export default function Page() {
  return <main className="narrow stack"><header className="section-head"><p className="eyebrow">Verified Seller · Pengajuan</p><h1>Verifikasi identitas usaha dan kanal resmi</h1><p>Tim SELIDIKI meninjau pengajuan secara manual. Tidak perlu unggah KTP. Lencana tidak menjamin transaksi.</p><Link href="/toko/contoh">Lihat contoh profil</Link></header><SellerApplication /></main>;
}