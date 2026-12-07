import type { Metadata } from 'next';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { CheckDesk } from '@/components/check-desk';
import { getBotLinks } from '@/lib/bot-links';

export const metadata: Metadata = {
  title: 'Cek Nomor, Rekening, Link Phishing & Pesan',
  description:
    'Periksa nomor HP, rekening bank, tautan phishing, file .APK, entitas ilegal OJK Satgas PASTI, atau tempel pesan chat mencurigakan di SELIDIKI Check.',
  alternates: { canonical: '/check' },
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const rawQuery = typeof params?.q === 'string' ? params.q.trim().slice(0, 500) : '';
  const { telegramUrl, whatsappUrl } = getBotLinks();

  return <>
    <section className="hero"><p className="eyebrow">Meja cek publik · Indonesia</p><h1>Cek sebelum percaya.</h1><p>Periksa nomor, rekening, tautan, atau isi pesan. Pahami tanda risikonya sebelum mengirim uang atau membagikan data.</p></section>
    <BotStrip telegramUrl={telegramUrl} whatsappUrl={whatsappUrl} />
    <CheckDesk initialQuery={rawQuery} />
  </>;
}