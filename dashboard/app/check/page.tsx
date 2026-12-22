import type { Metadata } from 'next';
import { connection } from 'next/server';
import { BotStrip } from '@/components/bot-strip';
import { CheckDesk } from '@/components/check-desk';
import { WaitlistForm } from '@/components/waitlist-form';
import { PwaInstallTrigger } from '@/components/pwa-install-banner';
import { getBotLinks } from '@/lib/bot-links';

export const metadata: Metadata = {
  title: 'Cek Nomor, Rekening, Link Phishing & Pesan',
  description:
    'Periksa nomor HP, rekening bank (104 bank & e-wallet), tautan phishing, file .APK, entitas ilegal OJK Satgas PASTI, atau tempel pesan chat mencurigakan di SELIDIKI Check.',
  alternates: { canonical: '/check' },
};

function readParam(value: string | string[] | undefined, maxLen: number): string {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' ? first.trim().slice(0, maxLen) : '';
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    mode?: string | string[];
    title?: string | string[];
    text?: string | string[];
    url?: string | string[];
  }>;
}) {
  await connection();
  const params = await searchParams;
  const rawQuery = readParam(params?.q, 500);
  const rawMode = readParam(params?.mode, 24);
  const shareTitle = readParam(params?.title, 200);
  const shareText = readParam(params?.text, 2000);
  const shareUrl = readParam(params?.url, 1000);
  const { telegramUrl, whatsappUrl } = getBotLinks();

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Meja cek publik · Indonesia</p>
        <h1>Cek sebelum percaya.</h1>
        <p>
          Periksa nomor rekening, nomor HP/WA, tautan, atau isi pesan. Pahami tanda risikonya sebelum
          mengirim uang atau membagikan data.
        </p>
        <PwaInstallTrigger compact />
      </section>
      <BotStrip telegramUrl={telegramUrl} whatsappUrl={whatsappUrl} />
      <CheckDesk
        initialQuery={rawQuery}
        initialMode={rawMode}
        shareTitle={shareTitle}
        shareText={shareText}
        shareUrl={shareUrl}
      />
      <WaitlistForm field />
    </>
  );
}
