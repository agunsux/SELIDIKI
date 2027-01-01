'use client';

import { useState, type FormEvent } from 'react';
import { api, errorText } from '@/lib/client';

type ImportResult = {
  batchId: string;
  received: number;
  inserted: number;
  approved: number;
  duplicatesSkipped: number;
  failed: number;
  errors?: Array<{ row: number; error: string; message: string }>;
};

const EXAMPLE_JSON = JSON.stringify(
  [
    {
      entityType: 'BANK_ACCOUNT',
      bankCode: 'BCA',
      rawValue: '1234567890',
      category: 'marketplace_scam',
      sourceLabel: 'community_verified',
      evidenceSummary: 'Ringkasan bukti terkurasi (tanpa NIK/KTP/data pelapor).',
      caseGroupId: 'KASUS-CONTOH-01',
      autoApprove: false,
    },
  ],
  null,
  2
);

function parseCsvToItems(csvText: string): Record<string, unknown>[] {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const parseLine = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    const row: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (h) row[h] = cols[i] ?? '';
    });
    if (typeof row.autoApprove === 'string') {
      row.autoApprove = row.autoApprove.toLowerCase() === 'true' || row.autoApprove === '1';
    }
    return row;
  });
}

export function BulkImportPanel() {
  const [payloadText, setPayloadText] = useState('');
  const [autoApprove, setAutoApprove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setResult(null);
    const trimmed = payloadText.trim();
    if (!trimmed) {
      setError('Tempel JSON array atau CSV laporan terkurasi terlebih dahulu.');
      return;
    }

    let items: unknown[];
    try {
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) items = parsed;
        else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items)) {
          items = (parsed as { items: unknown[] }).items;
        } else {
          setError('JSON harus berupa array atau objek dengan field "items".');
          return;
        }
      } else {
        items = parseCsvToItems(trimmed);
      }
    } catch {
      setError('Format JSON/CSV tidak valid.');
      return;
    }

    if (!items.length) {
      setError('Tidak ada baris valid untuk diimpor.');
      return;
    }

    setBusy(true);
    try {
      const res = await api('admin/reports/bulk-import', 'POST', { items, autoApprove });
      setResult(res as ImportResult);
      setPayloadText('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="paper-card stack" aria-labelledby="bulk-import-title">
      <div>
        <p className="eyebrow">Kurasi Data Aman UU PDP · Norek / WA / Link / Entitas</p>
        <h2 id="bulk-import-title">Impor Laporan Terkurasi (JSON / CSV)</h2>
        <p className="muted">
          Setiap baris otomatis dinormalisasi, di-hash HMAC-SHA256, disamarkan (<code>BCA •••• 4821</code>, <code>0812-••••-8890</code>), dideduplikasi, dan dicatat ke <code>moderation_audit_logs</code> tanpa menyimpan nomor mentah.
        </p>
      </div>
      <form onSubmit={onSubmit} className="stack">
        <label className="field">
          <span>Data JSON Array atau CSV (header: <code>entityType,bankCode,rawValue,category,sourceLabel,evidenceSummary,caseGroupId</code>)</span>
          <textarea
            rows={7}
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            placeholder={EXAMPLE_JSON}
            className="mono"
          />
        </label>
        <label className="choice">
          <input
            type="checkbox"
            checked={autoApprove}
            onChange={(e) => setAutoApprove(e.target.checked)}
          />
          <span>Langsung setujui (<code>APPROVED</code>) agar tayang di <code>/laporan-terbaru</code>. Jika tidak dicentang, laporan masuk antrean moderasi di bawah.</span>
        </label>
        {error && <p role="alert" className="note problem">{error}</p>}
        {result && (
          <p role="status" className="note">
            Batch <code>{result.batchId.slice(0, 8)}</code> selesai: diterima {result.received}, masuk {result.inserted}, disetujui {result.approved}, duplikat dilewati {result.duplicatesSkipped}, gagal {result.failed}.
          </p>
        )}
        <div className="form-actions">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? 'Mengimpor…' : 'Impor Batch Terkurasi'}
          </button>
          <button type="button" className="btn secondary" onClick={() => setPayloadText(EXAMPLE_JSON)}>
            Isi Contoh Format
          </button>
        </div>
      </form>
    </section>
  );
}
