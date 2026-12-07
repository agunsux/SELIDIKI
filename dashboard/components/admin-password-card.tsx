'use client';

import { useState, type FormEvent } from 'react';

type ChangePasswordResponse = {
  ok?: boolean;
  message?: string;
  error?: string;
};

export function AdminPasswordCard() {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setNotice('');

    const form = event.currentTarget;
    const fields = new FormData(form);
    const currentPassword = String(fields.get('currentPassword') || '');
    const newPassword = String(fields.get('newPassword') || '');
    const confirmPassword = String(fields.get('confirmPassword') || '');

    if (newPassword.length < 12) {
      setError('Kata sandi baru administrator minimal 12 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as ChangePasswordResponse;
      if (!res.ok) {
        setError(data.message || data.error || 'Gagal mengganti kata sandi.');
        return;
      }
      form.reset();
      setNotice('Kata sandi administrator berhasil diperbarui dan sesi lama telah dicabut.');
    } catch {
      setError('Koneksi terputus. Coba lagi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="paper-card narrow">
      <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
        Ganti Kata Sandi Admin (admin@selidiki.id)
      </summary>
      <form className="stack" style={{ marginTop: '.9rem' }} onSubmit={handleSubmit} method="post">
        <p className="muted">
          Minimal 12 karakter. Mengganti kata sandi otomatis mencabut seluruh sesi lama dan memperbarui cookie sesi Anda saat ini.
        </p>
        <label className="field">
          Kata sandi saat ini
          <input
            name="currentPassword"
            type="password"
            required
            maxLength={128}
            autoComplete="current-password"
          />
        </label>
        <div className="pair">
          <label className="field">
            Kata sandi baru (min. 12 karakter)
            <input
              name="newPassword"
              type="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
          <label className="field">
            Konfirmasi kata sandi baru
            <input
              name="confirmPassword"
              type="password"
              required
              minLength={12}
              maxLength={128}
              autoComplete="new-password"
            />
          </label>
        </div>
        {error && <p role="alert" className="note problem">{error}</p>}
        {notice && <p role="status" className="note">{notice}</p>}
        <div>
          <button className="btn" disabled={busy}>
            {busy ? 'Menyimpan…' : 'Simpan Kata Sandi Baru'}
          </button>
        </div>
      </form>
    </details>
  );
}
