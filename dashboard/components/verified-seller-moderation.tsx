'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, errorText } from '@/lib/client';

type SellerRow = {
  id: string;
  slug: string;
  businessName: string;
  category: string;
  categoryLabel: string;
  city: string | null;
  platformLinks: string[];
  maskedPhone: string;
  bankCode: string;
  maskedAccount: string;
  status: 'pending' | 'verified' | 'suspended' | 'revoked';
  verificationTier: string;
  verifiedAt: string | null;
  notesPublic: string | null;
  moderationNote: string | null;
  createdAt: string;
};

const STATUS_OPTIONS = [
  ['', 'Semua Status'],
  ['pending', 'Pending'],
  ['verified', 'Verified'],
  ['suspended', 'Suspended'],
  ['revoked', 'Revoked'],
] as const;

export function VerifiedSellerModeration() {
  const [filter, setFilter] = useState('pending');
  const [rows, setRows] = useState<SellerRow[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const qs = filter ? `?status=${encodeURIComponent(filter)}` : '';
    void api<{ items: SellerRow[] }>(`admin/sellers${qs}`, 'GET', undefined, undefined, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setRows(res.items || []);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorText(err));
      });
    return () => controller.abort();
  }, [filter, revision]);

  async function updateStatus(row: SellerRow, status: SellerRow['status']) {
    if (status === 'revoked' && !window.confirm(`Cabut lencana Verified Seller untuk ${row.businessName}?`)) return;
    setBusy(true);
    setError('');
    try {
      await api(`admin/sellers/${row.id}/status`, 'PATCH', {
        status,
        note: notes[row.id] ?? row.moderationNote ?? '',
      });
      setRevision((n) => n + 1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="paper-card stack" aria-labelledby="v114-seller-mod-title">
      <div>
        <p className="eyebrow">Verified Seller Pilot · /v/[slug]</p>
        <h2 id="v114-seller-mod-title">Moderasi Verified Seller (v1.14)</h2>
        <p className="muted">
          Tinjau pengajuan dari <code>/verifikasi-penjual</code>. Hanya penjual berstatus <strong>verified</strong> yang tampil di halaman publik <code>/v/[slug]</code>.
        </p>
      </div>

      <label className="field">
        Filter status pengajuan
        <select
          value={filter}
          disabled={busy}
          onChange={(e) => {
            setError('');
            setRows([]);
            setFilter(e.target.value);
          }}
        >
          {STATUS_OPTIONS.map(([val, label]) => (
            <option key={val || 'all'} value={val}>{label}</option>
          ))}
        </select>
      </label>

      {error && <p className="note problem" role="alert">{error}</p>}
      {!rows.length && <p className="muted">Belum ada pengajuan pada filter ini.</p>}

      {rows.map((row) => (
        <article key={row.id} className="stack divider">
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <div>
              <h3 style={{ margin: 0 }}>{row.businessName}</h3>
              <p className="mono text-sm muted" style={{ margin: 0 }}>
                /v/{row.slug} · {row.categoryLabel}{row.city ? ` · ${row.city}` : ''}
              </p>
            </div>
            <span className="pill">{row.status.toUpperCase()}</span>
          </div>
          <p className="mono text-sm" style={{ margin: 0 }}>
            {row.maskedPhone} · {row.maskedAccount}
          </p>
          {row.notesPublic && <p className="text-sm muted" style={{ margin: 0 }}>Catatan publik: {row.notesPublic}</p>}
          {row.platformLinks.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
              {row.platformLinks.map((link) => (
                <li key={link} className="text-sm">
                  <a href={link} target="_blank" rel="noopener noreferrer">{link}</a>
                </li>
              ))}
            </ul>
          )}
          <label className="field">
            Catatan audit admin
            <textarea
              rows={2}
              maxLength={500}
              value={notes[row.id] ?? row.moderationNote ?? ''}
              onChange={(e) => setNotes((prev) => ({ ...prev, [row.id]: e.target.value }))}
            />
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="btn accent"
              disabled={busy || row.status === 'verified'}
              onClick={() => void updateStatus(row, 'verified')}
            >
              Setujui (Verified)
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={busy || row.status === 'suspended'}
              onClick={() => void updateStatus(row, 'suspended')}
            >
              Tangguhkan
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={busy || row.status === 'revoked'}
              onClick={() => void updateStatus(row, 'revoked')}
            >
              Cabut (Revoke)
            </button>
            {row.status === 'verified' && (
              <Link href={`/v/${row.slug}`} className="btn secondary" target="_blank">
                Lihat Halaman ↗
              </Link>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
