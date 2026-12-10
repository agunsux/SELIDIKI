'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ApiError, api, errorText, takePrefill } from '@/lib/client';
import { categories, provinces } from '@/lib/contracts';
import { emptyEntity, EntityFields } from './entity-fields';

export function Intake({ report }: { report: boolean }) {
  const path = report ? '/lapor' : '/sanggah';
  const [input, setInput] = useState(emptyEntity);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useEffect(() => { const value = takePrefill(path); if (value) setInput(value); }, [path]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const read = (key: string) => String(data.get(key) || '').trim();
    const evidenceRef = read('evidenceRef');
    setError(''); setSuccess(''); setBusy(true);
    try {
      if (report) {
        if (!data.has('consent')) return setError('Persetujuan pemrosesan data diperlukan.');
        if (evidenceRef && !/^https?:\/\//i.test(evidenceRef)) return setError('Gunakan tautan bukti dengan awalan https:// atau http://.');
        await api('reports','POST',{ ...input, category: read('category'), province: read('province'), description:read('description'), evidenceRef, evidenceMetadata: read('evidenceNote') ? { note: read('evidenceNote') } : undefined }, read('token'));
        setSuccess('Laporan diterima dan masuk antrean moderasi. Skor dapat berubah setelah laporan disetujui.');
      } else {
        await api('disputes','POST',{ ...input, claimantContact:read('claimantContact'), reason:read('reason'), evidenceRef });
        setSuccess('Sanggahan diterima dan masuk antrean tinjauan.');
      }
      form.reset(); setInput(emptyEntity);
    } catch (err) {
      setError(report && err instanceof ApiError && err.status === 409 ? 'Anda sudah pernah melaporkan entitas ini sebelumnya' : errorText(err));
    } finally { setBusy(false); }
  }
  return <form method="post" className="paper-card stack narrow" onSubmit={submit}>
    <EntityFields input={input} change={setInput} />
    {report ? <>
      <div className="pair"><label className="field">Kategori<select name="category" defaultValue="" required><option value="" disabled>Pilih kategori</option>{Object.entries(categories).map(([code,label]) => <option value={code} key={code}>{label}</option>)}</select></label>
      <label className="field">Provinsi<select name="province" defaultValue="" required><option value="" disabled>Pilih provinsi</option>{provinces.map(p => <option key={p}>{p}</option>)}</select></label></div>
      <label className="field">Kronologi<textarea name="description" rows={5} maxLength={2000} required placeholder="Jelaskan apa yang terjadi tanpa mencantumkan informasi rahasia." /></label>
      <label className="field">Tautan bukti (opsional)<input name="evidenceRef" type="url" maxLength={500} /></label>
      <label className="field">Catatan bukti (opsional)<input name="evidenceNote" maxLength={250} /></label>
      <p id="report-auth" className="muted"><Link href="/login?next=/lapor">Masuk ke akun SELIDIKI</Link> untuk mengirim laporan.</p>
      <details><summary>Opsi pelapor lama</summary><label className="field">Token akun lama (opsional)<input name="token" type="password" autoComplete="off" maxLength={8192} aria-describedby="report-auth" /></label></details>
      <label className="choice"><input type="checkbox" name="consent" required /><span>Saya menyetujui pemrosesan data untuk verifikasi dan moderasi laporan sesuai <Link className="text-link" href="/privasi">Kebijakan Privasi (UU PDP)</Link>.</span></label>
    </> : <>
      <label className="field">Kontak pemohon<input name="claimantContact" required minLength={4} maxLength={250} autoComplete="off" placeholder="Alamat surel atau nomor yang dapat dihubungi" /></label>
      <label className="field">Alasan koreksi atau permintaan penghapusan<textarea name="reason" required minLength={10} maxLength={2000} rows={5} /></label>
      <label className="field">Referensi bukti (opsional)<input name="evidenceRef" maxLength={500} /></label>
      <p className="note">Sesuai UU PDP, hanya isi data yang diperlukan untuk peninjauan. Kontak diolah menjadi hash. Baca <Link className="text-link" href="/privasi">Kebijakan Privasi</Link>.</p>
    </>}
    {error && <p role="alert" className="note problem">{error}</p>}
    {success && <p role="status" className="note">{success}</p>}
    <div><button className="btn" disabled={busy}>{busy ? 'Mengirim…' : report ? 'Kirim laporan' : 'Kirim sanggahan'}</button></div>
  </form>;
}