import type { Metadata } from 'next';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { CheckDesk } from '@/components/check-desk';
import { getBotLinks } from '@/lib/bot-links';

export const metadata: Metadata = { title: 'Cek Nomor, Rekening & Pesan', alternates: { canonical: '/check' } };

export default async function Page() {
  await connection();
  const { telegramUrl, whatsappUrl } = getBotLinks();

  return <>
    <section className="hero"><p className="eyebrow">Meja cek publik · Indonesia</p><h1>Cek sebelum percaya.</h1><p>Periksa nomor, rekening, atau isi pesan. Pahami tanda risikonya sebelum mengirim uang atau membagikan data.</p></section>
    <BotStrip telegramUrl={telegramUrl} whatsappUrl={whatsappUrl} />
    <CheckDesk />
  </>;
}