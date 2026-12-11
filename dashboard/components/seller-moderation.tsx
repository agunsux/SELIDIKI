'use client';
import { useEffect, useState } from 'react';
import { api, errorText } from '@/lib/client';

type Merchant = { id: string; name: string; slug: string; status: string; effectiveStatus: string; planTier: string | null; officialPhoneMasked: string; officialAccountMasked: string; accountHolderName: string | null; verificationCode: string | null; reviewNote: string | null; expiresAt: string | null; storeLinks: string[] };
type Action = 'APPROVE' | 'UNDER_REVIEW' | 'REVOKE';
const plans: Record<string, string> = { seller_6m_49k: '6 bulan', seller_12m_99k: '1 tahun', warung_pilot_free: 'Pilot Warung · 6 bulan' };

export function SellerModeration() {
  const [status, setStatus] = useState('PENDING');
  const [rows, setRows] = useState<Merchant[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ items: Merchant[] }>(`admin/merchants?status=${status}`, 'GET', undefined, undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setRows(data.items); })
      .catch(error => { if (!controller.signal.aborted) setError(errorText(error)); });
    return () => controller.abort();
  }, [status, revision]);
  async function moderate(row: Merchant, action: Action) {
    if (action === 'APPROVE' && !window.confirm('Sudah memeriksa identitas usaha, kepemilikan WhatsApp, dan bukti dari rekening terdaftar?')) return;
    if (action === 'REVOKE' && !window.confirm(`Cabut lencana untuk ${row.name}?`)) return;
    setBusy(true); setError('');
    try {
      await api(`admin/merchants/${row.id}/status`, 'PATCH', { action, review_note: notes[row.id] ?? row.reviewNote ?? '' });
      setNotes(previous => { const next = { ...previous }; delete next[row.id]; return next; });
      setRevision(n => n + 1);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <section className="paper-card stack" aria-labelledby="seller-admin-title"><div><p className="eyebrow">Moderasi usaha</p><h2 id="seller-admin-title">Verified Sellers</h2><p>Setujui hanya setelah bukti kepemilikan diverifikasi. Laporan aktif dapat menonaktifkan badge tanpa mengubah keputusan admin.</p></div>
    <label className="field">Filter status tersimpan<select value={status} disabled={busy} onChange={e => {setRows([]); setError(''); setStatus(e.target.value);}}>{['PENDING','VERIFIED','UNDER_REVIEW','REVOKED','EXPIRED'].map(value => <option key={value}>{value}</option>)}</select></label>
    {error && <p className="note problem" role="alert">{error}</p>}
    {!rows.length && <p className="muted">Tidak ada pengajuan untuk ditampilkan.</p>}
    {rows.map(row => <article className="stack divider" key={row.id}><h3>{row.name}</h3><p className="mono">{row.slug} · {row.status} / publik: {row.effectiveStatus}</p>
      <p>{plans[row.planTier ?? ''] || 'Pilot lama'} · {row.officialPhoneMasked} · {row.officialAccountMasked} {row.accountHolderName ? `· ${row.accountHolderName}` : ''}</p>
      {row.verificationCode && <p>Kode: <strong className="mono">{row.verificationCode}</strong></p>}
      {!!row.storeLinks.length && <ul>{row.storeLinks.map(link => <li key={link}><a href={link} target="_blank" rel="noopener noreferrer">{link}</a></li>)}</ul>}
      <label className="field">Catatan internal<textarea maxLength={1000} value={notes[row.id] ?? row.reviewNote ?? ''} onChange={e => setNotes(previous => ({ ...previous, [row.id]: e.target.value }))} /></label>
      <div className="inline"><button className="btn accent" disabled={busy} onClick={() => void moderate(row,'APPROVE')}>Setujui · {plans[row.planTier ?? ''] || '6 bulan'}</button><button className="btn secondary" disabled={busy} onClick={() => void moderate(row,'UNDER_REVIEW')}>Tandai ditinjau</button><button className="btn secondary" disabled={busy} onClick={() => void moderate(row,'REVOKE')}>Cabut</button></div></article>)}
  </section>;
}