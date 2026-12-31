'use client';

import { useState, type FormEvent } from 'react';
import { api, errorText } from '@/lib/client';
import type { WaitlistResult } from '@/lib/contracts';

const PLANS = [
  ['keluarga_tahunan', 'SELIDIKI Keluarga (Uji Minat Pre-Order)'],
  ['pro_individu', 'Paket Pro Individu'],
  ['verified_seller_pro', 'Verified Seller Pro'],
  ['pro_umkm', 'Paket Pro & Verified UMKM'],
  ['api_b2b', 'Integrasi API B2B & Fintech'],
  ['android_beta', 'Akses Awal Android Beta'],
] as const;

const FIELD_PLANS = [
  ['personal_early', 'Pribadi (Android/Web)'],
  ['family_early', 'SELIDIKI Keluarga (Lindungi HP Orang Tua)'],
  ['keluarga_tahunan', 'SELIDIKI Keluarga Tahunan (Uji Minat)'],
] as const;

export function WaitlistForm({
  field = false,
  defaultPlan,
}: {
  field?: boolean;
  defaultPlan?: string;
}) {
  const [email, setEmail] = useState('');
  const [planInterest, setPlanInterest] = useState<string>(
    defaultPlan || (field ? 'personal_early' : 'keluarga_tahunan')
  );
  const [deviceCount, setDeviceCount] = useState('3');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WaitlistResult>();
  const [error, setError] = useState('');

  const showDeviceCount = planInterest === 'keluarga_tahunan' || planInterest === 'family_early';

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const parsedDevices = showDeviceCount ? Number.parseInt(deviceCount, 10) : undefined;
      const res = await api<WaitlistResult>('waitlist', 'POST', {
        email: email.trim(),
        planInterest,
        deviceCount: parsedDevices && parsedDevices >= 1 && parsedDevices <= 20 ? parsedDevices : undefined,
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
        <h2>{field ? 'SELIDIKI Keluarga & Akses Awal Android' : 'Dapatkan kabar saat Paket Pro & Verified UMKM dibuka'}</h2>
        <p className="muted">
          {field ? 'Anda boleh mengisi tanpa kontak. Jika diberikan, kontak hanya dipakai untuk mengenali pendaftaran ganda, bukan untuk menghubungi Anda. Komentar disimpan: jangan tulis nama, nomor rekening, atau data pribadi.' : 'Tidak ada pembayaran atau kartu kredit selama Public Beta. Alamat email disimpan sebagai hash satu arah.'}
        </p>
      </div>

      <label className="field">
        {field || planInterest === 'keluarga_tahunan' ? 'Email atau nomor WhatsApp (opsional)' : 'Alamat email'}
        <input
          type={field || planInterest === 'keluarga_tahunan' ? 'text' : 'email'}
          required={!field && planInterest !== 'keluarga_tahunan'}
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
          {(field ? FIELD_PLANS : PLANS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>

      {showDeviceCount && (
        <label className="field">
          Perkiraan jumlah HP keluarga yang dilindungi (opsional)
          <input
            type="number"
            min={1}
            max={20}
            value={deviceCount}
            onChange={(e) => setDeviceCount(e.target.value)}
          />
        </label>
      )}

      <label className="field">
        {field ? 'Fitur apa yang paling Anda butuhkan? (opsional)' : 'Catatan kebutuhan (opsional, jangan kirim data sensitif/OTP)'}
        <input
          type="text"
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={field ? 'Misalnya, bantu orang tua mengenali pesan palsu' : 'Contoh: Toko online ingin lencana Verified UMKM'}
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
