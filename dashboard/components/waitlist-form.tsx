'use client';

import { useState, type FormEvent } from 'react';
import { api, errorText } from '@/lib/client';
import type { WaitlistResult } from '@/lib/contracts';

const PLANS = [
  ['pro_umkm', 'Paket Pro & Verified UMKM'],
  ['api_b2b', 'Integrasi API B2B & Fintech'],
  ['android_beta', 'Akses Awal Android Beta'],
] as const;

export function WaitlistForm() {
  const [email, setEmail] = useState('');
  const [planInterest, setPlanInterest] = useState<string>('pro_umkm');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WaitlistResult>();
  const [error, setError] = useState('');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const res = await api<WaitlistResult>('waitlist', 'POST', {
        email: email.trim(),
        planInterest,
        note: note.trim() || undefined,
      });
      setResult(res);
      setEmail('');
      setNote('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="paper-card stack" onSubmit={onSubmit}>
      <div>
        <p className="eyebrow">Daftar Tunggu Public Beta</p>
        <h2>Dapatkan kabar saat Paket Pro &amp; Verified UMKM dibuka</h2>
        <p className="muted">
          Tidak ada pembayaran atau kartu kredit selama Public Beta. Sesuai prinsip UU PDP, alamat email disimpan sebagai hash HMAC-SHA256 terenkripsi satu arah pada basis data daftar tunggu.
        </p>
      </div>

      <label className="field">
        Alamat email
        <input
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="nama@usaha.id"
        />
      </label>

      <label className="field">
        Minat fitur
        <select value={planInterest} onChange={(e) => setPlanInterest(e.target.value)}>
          {PLANS.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>

      <label className="field">
        Catatan kebutuhan (opsional, jangan kirim data sensitif/OTP)
        <input
          type="text"
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Contoh: Toko online ingin lencana Verified UMKM"
        />
      </label>

      <button className="btn accent" type="submit" disabled={busy}>
        {busy ? 'Mendaftarkan…' : 'Gabung Daftar Tunggu Gratis'}
      </button>

      {result && (
        <p className="note" role="status" aria-live="polite">
          <strong>{result.status === 'REGISTERED' ? 'Terdaftar!' : 'Sudah tercatat.'}</strong> {result.message}
        </p>
      )}
      {error && (
        <p className="note problem" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
