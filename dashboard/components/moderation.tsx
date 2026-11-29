'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, ApiError, errorText } from '@/lib/client';
import { banks, categories } from '@/lib/contracts';

const storageKey = 'selidiki-moderator';
const reportQueue = 'admin/reports?status=PENDING';
type Tab = 'reports' | 'disputes' | 'merchants';
type Item = { id: string | number; entity: { maskedDisplay: string | null }; created_at: string };
type Report = Item & { category: string; province: string | null; evidenceMetadata: unknown; evidenceRef: string | null };
type Dispute = Item & { reason: string; evidence_ref: string | null };

export function Moderation() {
  const [token, setToken] = useState('');
  const [tab, setTab] = useState<Tab>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [merchant, setMerchant] = useState('');
  const [origin, setOrigin] = useState('');
  const [refresh, setRefresh] = useState(0);
  const epoch = useRef(0);
  useEffect(() => { try { setToken(sessionStorage.getItem(storageKey) || ''); } catch {} setOrigin(location.origin); }, []);
  function logout() {
    epoch.current++;
    try { sessionStorage.removeItem(storageKey); } catch {}
    setToken(''); setReports([]); setDisputes([]); setMerchant(''); setNotice(''); setError(''); setBusy(false); setLoading(false); setTab('reports');
  }
  function failure(err: unknown) {
    if (err instanceof ApiError && [401,403].includes(err.status)) logout();
    setError(errorText(err));
  }
  useEffect(() => {
    if (!token || tab === 'merchants') return;
    const ctrl = new AbortController();
    setLoading(true);
    const query = tab === 'reports'
      ? api<{ reports: Report[] }>(reportQueue, 'GET', undefined, token, ctrl.signal).then(r => { if (!ctrl.signal.aborted) setReports(r.reports); })
      : api<{ disputes: Dispute[] }>('admin/disputes?status=OPEN', 'GET', undefined, token, ctrl.signal).then(r => { if (!ctrl.signal.aborted) setDisputes(r.disputes); });
    query.catch(err => { if (!ctrl.signal.aborted) { setReports([]); setDisputes([]); failure(err); } }).finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [token, tab, refresh]);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget;
    const candidate = String(new FormData(form).get('token') || '').trim();
    setBusy(true); setError('');
    try {
      const data = await api<{ reports: Report[] }>(reportQueue, 'GET', undefined, candidate);
      try { sessionStorage.setItem(storageKey, candidate); } catch { setError('Penyimpanan sesi diblokir. Aktifkan penyimpanan sesi untuk masuk.'); return; }
      form.reset(); setReports(data.reports); setToken(candidate);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  async function perform(path: string, method: string, data: object, onSuccess: (r: { merchant?: { slug: string } }) => void) {
    const started = epoch.current;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<{ merchant?: { slug: string } }>(path, method, data, token);
      if (epoch.current === started) onSuccess(result);
    } catch (err) { if (epoch.current === started) { failure(err); setRefresh(n => n + 1); } }
    finally { if (epoch.current === started) setBusy(false); }
  }
  function handleReport(e: FormEvent<HTMLFormElement>, id: Item['id']) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!submitter) return;
    const fields = new FormData(e.currentTarget);
    void perform(`admin/reports/${id}`, 'PATCH', { status: submitter.value, scoreDelta: Number(fields.get('delta')), note: fields.get('note') }, () => {
      setReports(rows => rows.filter(item => item.id !== id)); setNotice('Keputusan laporan tersimpan.');
    });
  }
  function handleDispute(e: FormEvent<HTMLFormElement>, id: Item['id']) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!submitter) return;
    void perform(`admin/disputes/${id}`, 'PATCH', { status: submitter.value, adminNote: new FormData(e.currentTarget).get('note') }, () => {
      setDisputes(rows => rows.filter(item => item.id !== id)); setNotice('Keputusan sanggahan tersimpan.');
    });
  }
  if (!token) return <form method="post" className="paper-card narrow stack" onSubmit={login}><h2>Masuk sebagai moderator</h2><label className="field">Token akses moderator<input name="token" type="password" autoComplete="off" maxLength={8192} required /></label><p className="muted">Gunakan token JWT admin yang diterbitkan pengelola. Token hanya disimpan dalam sesi tab ini.</p>{error && <p role="alert" className="note problem">{error}</p>}<div><button className="btn" disabled={busy}>{busy ? 'Memeriksa akses…' : 'Masuk'}</button></div></form>;

  return <div className="stack">
    <div className="form-actions"><button className="btn secondary" onClick={logout}>Keluar</button>{tab !== 'merchants' && <button className="btn secondary" disabled={busy || loading} onClick={() => {setError('');setRefresh(n => n + 1);}}>Muat ulang antrean</button>}</div>
    <div className="modes" role="group" aria-label="Bagian moderasi">{([['reports','Antrean Laporan'],['disputes','Antrean Sanggahan'],['merchants','Registrasi Lencana Usaha']] as const).map(([key,label]) => <button key={key} disabled={busy} aria-pressed={tab === key} onClick={() => {setLoading(key !== 'merchants' && key !== tab);setTab(key);setError('');setNotice('');}}>{label}</button>)}</div>
    {error && <p className="note problem" role="alert">{error}</p>}{notice && <p className="note" role="status">{notice}</p>}
    {tab === 'reports' && <section className="stack"><h2>Laporan menunggu tinjauan</h2>{loading ? <p role="status">Memuat antrean…</p> : !reports.length && !error ? <p>Belum ada laporan dalam antrean.</p> : reports.map(r => <article key={r.id} className="paper-card stack">
      <div><h3 className="mono">{r.entity.maskedDisplay || 'Identitas tersamar tidak tersedia'}</h3><p>{categories[r.category] || 'Lainnya'} · {r.province || 'Provinsi tidak tercatat'} · {formatDate(r.created_at)}</p></div>
      {(r.evidenceRef || r.evidenceMetadata != null) && <details className="note"><summary>Bukti laporan</summary>{r.evidenceRef && <p className="mono">{r.evidenceRef}</p>}{r.evidenceMetadata != null && <p className="mono">{typeof r.evidenceMetadata === 'string' ? r.evidenceMetadata : JSON.stringify(r.evidenceMetadata, null, 2)}</p>}</details>}
      <form className="stack" onSubmit={e => handleReport(e, r.id)}><div className="pair"><label className="field">Tambahan skor jika disetujui<select name="delta" defaultValue="10">{[1,5,10,15,20,25,30,50,75,100].map(n => <option key={n} value={n}>+{n}</option>)}</select></label><label className="field">Catatan moderasi<input name="note" maxLength={500} /></label></div><div className="form-actions"><button className="btn" value="APPROVED" disabled={busy}>Setujui laporan</button><button className="btn danger" value="REJECTED" disabled={busy}>Tolak laporan</button></div></form>
    </article>)}</section>}
    {tab === 'disputes' && <section className="stack"><h2>Sanggahan terbuka</h2>{loading ? <p role="status">Memuat antrean…</p> : !disputes.length && !error ? <p>Belum ada sanggahan terbuka.</p> : disputes.map(d => <article key={d.id} className="paper-card stack">
      <div><h3 className="mono">{d.entity.maskedDisplay || 'Identitas tersamar tidak tersedia'}</h3><p>{formatDate(d.created_at)}</p></div><p>{d.reason}</p>{d.evidence_ref && <p className="mono">Referensi bukti: {d.evidence_ref}</p>}
      <form className="stack" onSubmit={e => handleDispute(e, d.id)}><label className="field">Catatan moderator<input name="note" maxLength={500} /></label><div className="form-actions"><button className="btn" value="RESOLVED_CLEARED" disabled={busy}>Terima dan koreksi</button><button className="btn danger" value="REJECTED" disabled={busy}>Tolak sanggahan</button></div></form>
    </article>)}</section>}
    {tab === 'merchants' && <form className="paper-card narrow stack" onSubmit={e => {
      e.preventDefault(); setMerchant(''); const form = e.currentTarget;
      void perform('admin/merchants','POST',Object.fromEntries(new FormData(form)), result => { setMerchant(result.merchant?.slug || ''); setNotice('Data usaha terverifikasi tersimpan.'); form.reset(); });
    }}><h2>Registrasi Lencana Usaha</h2>
      <div className="pair"><label className="field">Alamat pendek toko<input name="slug" required pattern="[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*" maxLength={100} placeholder="kopi-bandung-official" /></label><label className="field">Nama usaha<input name="businessName" required minLength={2} maxLength={255} /></label><label className="field">Kategori usaha<input name="category" required maxLength={64} /></label><label className="field">Kota<input name="city" required maxLength={128} /></label><label className="field">Nomor WhatsApp resmi<input name="officialPhone" required maxLength={64} type="tel" /></label><label className="field">Bank resmi<select name="officialBankCode" required>{banks.map(([code,name]) => <option key={code} value={code}>{name}</option>)}</select></label><label className="field">Nomor rekening resmi<input name="officialBankAccount" required maxLength={64} inputMode="numeric" /></label><label className="field">Tingkat verifikasi<select name="verificationLevel"><option value="PILOT">Uji coba</option><option value="VERIFIED">Terverifikasi</option></select></label></div>
      <div><button className="btn" disabled={busy}>Simpan data usaha</button></div>{merchant && <div className="note"><p>Tautan verifikasi yang dapat dibagikan:</p><Link href={`/toko/${encodeURIComponent(merchant)}`} className="text-link mono">{origin}/toko/{merchant}</Link></div>}
    </form>}
  </div>;
}
function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? 'Waktu tidak tersedia' : new Intl.DateTimeFormat('id-ID', { dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Jakarta' }).format(date) + ' WIB';
}