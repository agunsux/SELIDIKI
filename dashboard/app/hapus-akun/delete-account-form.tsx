'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';

export function DeleteAccountForm() {
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/v1/public/account-deletion-request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ email: data.get('email'), password: data.get('password'), confirmed: data.has('confirmed') }),
      });
      if (response.ok && (await response.json()).ok === true) {
        setDeleted(true);
      } else {
        setError(({ 400: 'Periksa kembali isian dan konfirmasi Anda.', 401: 'Email atau kata sandi salah, atau akun sudah dihapus.',
          403: 'Penghapusan ditolak. Akun administrator tidak dapat dihapus di sini.', 429: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' } as Record<number, string>)[response.status] || 'Penghapusan belum terkonfirmasi. Coba lagi nanti.');
      }
    } catch {
      setError('Penghapusan belum terkonfirmasi. Periksa koneksi Anda sebelum mencoba lagi.');
    } finally {
      const password = form.elements.namedItem('password');
      if (password instanceof HTMLInputElement) password.value = '';
      setBusy(false);
    }
  }

  if (deleted) return <section className="paper-card stack" role="status">
    <h2>Akun telah dihapus</h2><p>Semua sesi akun tidak berlaku lagi.</p><Link href="/">Kembali ke beranda</Link>
  </section>;

  return <form className="paper-card stack" method="post" action="/api/v1/public/account-deletion-request" onSubmit={submit}>
    <h2>Konfirmasi penghapusan</h2>
    <fieldset disabled={busy} className="stack">
      <label className="field">Email akun<input name="email" type="email" autoComplete="username" maxLength={254} required /></label>
      <label className="field">Kata sandi saat ini<input name="password" type="password" autoComplete="current-password" maxLength={128} required /></label>
      <label className="choice"><input name="confirmed" type="checkbox" required /><span>Saya memahami bahwa akun dan aksesnya tidak dapat dipulihkan.</span></label>
      <div><button className="btn" type="submit">{busy ? 'Menghapus…' : 'Hapus akun permanen'}</button></div>
    </fieldset>
    {error && <p role="alert" className="note problem">{error}</p>}
  </form>;
}