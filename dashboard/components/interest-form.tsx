'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';

export function InterestForm({ kind, inbox }: { kind: 'demo' | 'beta'; inbox?: string }) {
  const [opened, setOpened] = useState(false);
  const demo = kind === 'demo';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inbox) return;
    const form = event.currentTarget;
    const value = (key: string) => form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-field="${key}"]`)?.value.trim() ?? '';
    const subject = demo ? 'Permintaan demo SELIDIKI' : 'Minat Android Beta SELIDIKI';
    const email = value('email');
    const body = demo
      ? `Halo SELIDIKI, saya ingin meminta demo API.\n\nPerusahaan: ${value('company')}\nEmail kerja: ${email}\nKebutuhan: ${value('message')}`
      : `Halo SELIDIKI, saya ingin mendapat kabar Android Beta.\n\nEmail: ${email}`;
    setOpened(true);
    window.location.href = `mailto:${inbox}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  if (!inbox) return <p className="interest-note">{demo ? 'Kanal permintaan demo belum dibuka.' : 'Pendaftaran Android Beta belum dibuka.'} <Link href="/check">Coba versi web</Link> sementara ini.</p>;

  return <form className="interest-form" onSubmit={submit}>
    {demo && <label className="field">Perusahaan<input data-field="company" autoComplete="organization" required maxLength={100} /></label>}
    <label className="field">{demo ? 'Email kerja' : 'Alamat email'}<input data-field="email" type="email" autoComplete="email" required maxLength={254} placeholder="nama@contoh.id" /></label>
    {demo && <label className="field">Kebutuhan integrasi<textarea data-field="message" rows={3} maxLength={500} placeholder="Ceritakan kebutuhan tim, tanpa data nasabah" /></label>}
    <button className="landing-button" type="submit">{demo ? 'Siapkan email demo' : 'Siapkan email daftar tunggu'} <span aria-hidden>↗</span></button>
    <p className="interest-note">Draf dibuka di aplikasi email. Kirim draf untuk {demo ? 'menghubungi tim' : 'meminta kabar Beta'}. <Link href="/privasi">Kebijakan Privasi</Link></p>
    {opened && <p className="interest-note" role="status">Jika draf belum muncul, buka aplikasi email Anda dan hubungi <a href={`mailto:${inbox}`}>{inbox}</a>. Belum ada email yang dikirim dari situs ini.</p>}
  </form>;
}