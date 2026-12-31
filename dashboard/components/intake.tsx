'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ApiError, api, errorText, takePrefill } from '@/lib/client';
import { categories, provinces } from '@/lib/contracts';
import { emptyEntity, EntityFields } from './entity-fields';

type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<{ 0?: { transcript?: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function Intake({ report }: { report: boolean }) {
  const path = report ? '/lapor' : '/sanggah';
  const [input, setInput] = useState(emptyEntity);
  const [description, setDescription] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const recRef = useRef<SpeechRec | null>(null);
  useEffect(() => {
    const value = takePrefill(path);
    if (value) setInput(value);
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, [path]);

  function toggleDictation() {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const w = typeof window !== 'undefined'
      ? (window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec })
      : null;
    const Ctor = w?.SpeechRecognition || w?.webkitSpeechRecognition;
    if (!Ctor) {
      setError('Browser ini belum mendukung dikte suara id-ID. Silakan ketik kronologi singkat.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'id-ID';
      rec.continuous = false;
      rec.interimResults = true;
      rec.onresult = (event) => {
        let out = '';
        for (let i = 0; i < event.results.length; i += 1) {
          out += event.results[i]?.[0]?.transcript || '';
        }
        if (out.trim()) setDescription(out.trim().slice(0, 2000));
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setError('');
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  }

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
        await api('reports','POST',{ ...input, category: read('category'), province: read('province'), description: description.trim() || read('description'), evidenceRef, evidenceMetadata: read('evidenceNote') ? { note: read('evidenceNote') } : undefined }, read('token'));
        setSuccess('Laporan diterima dan masuk antrean moderasi. Skor dapat berubah setelah laporan disetujui dan langsung memperbarui sinyal Velocity 24 jam.');
      } else {
        await api('disputes','POST',{ ...input, claimantContact:read('claimantContact'), reason:read('reason'), evidenceRef });
        setSuccess('Sanggahan diterima dan masuk antrean tinjauan.');
      }
      form.reset(); setInput(emptyEntity); setDescription('');
    } catch (err) {
      setError(report && err instanceof ApiError && err.status === 409 ? 'Anda sudah pernah melaporkan entitas ini sebelumnya' : errorText(err));
    } finally { setBusy(false); }
  }
  return <form method="post" className="paper-card stack narrow" onSubmit={submit}>
    <EntityFields input={input} change={setInput} />
    {report ? <>
      <div className="pair"><label className="field">Kategori<select name="category" defaultValue="" required><option value="" disabled>Pilih kategori</option>{Object.entries(categories).map(([code,label]) => <option value={code} key={code}>{label}</option>)}</select></label>
      <label className="field">Provinsi<select name="province" defaultValue="" required><option value="" disabled>Pilih provinsi</option>{provinces.map(p => <option key={p}>{p}</option>)}</select></label></div>
      <label className="field">
        <span className="inline" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Kronologi singkat</span>
          <button type="button" className="btn secondary" onClick={toggleDictation} style={{ padding: '0.2rem 0.6rem', fontSize: '0.85rem' }}>
            {listening ? '■ Hentikan Suara' : '🎙 Dikte (id-ID)'}
          </button>
        </span>
        <textarea
          name="description"
          rows={4}
          maxLength={2000}
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Jelaskan kronologi singkat tanpa mencantumkan OTP, PIN, atau kata sandi."
        />
      </label>
      <label className="field">Tautan bukti referensi (opsional)<input name="evidenceRef" type="url" maxLength={500} placeholder="https://..." /></label>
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