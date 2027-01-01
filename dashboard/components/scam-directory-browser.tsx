'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { ScamDirectoryItem, ScamDirectoryResponse } from '@/lib/contracts';

const TABS = [
  { id: 'all', label: 'Semua' },
  { id: 'bank_account', label: 'Rekening Bank' },
  { id: 'phone', label: 'WhatsApp / HP' },
  { id: 'url_domain', label: 'Link & Domain' },
  { id: 'illegal_entity', label: 'Entitas Ilegal (OJK/Bappebti)' },
] as const;

const TYPE_BADGE: Record<string, string> = {
  bank_account: 'Rekening Bank',
  phone: 'WhatsApp / HP',
  url_domain: 'Link & Domain',
  illegal_entity: 'Entitas Ilegal',
};

const SOURCE_BADGE: Record<string, string> = {
  community_verified: 'Komunitas Terverifikasi',
  ojk_satgas_pasti: 'OJK Satgas PASTI',
  bappebti_illegal: 'Bappebti / Kemendag',
  phishtank: 'PhishTank Global',
  cert_pl: 'CERT.PL Global',
};

const LINKED_TYPE_LABEL: Record<string, string> = {
  PHONE: 'nomor WA/HP',
  BANK_ACCOUNT: 'rekening bank',
  URL_DOMAIN: 'tautan/domain',
  ILLEGAL_ENTITY: 'entitas ilegal',
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeZone: 'Asia/Jakarta',
  }).format(d);
}

function formatLinkedSummary(item: ScamDirectoryItem): string | null {
  if (!item.linkedEntitiesCount) return null;
  if (item.linkedEntityTypes.length > 0) {
    const names = item.linkedEntityTypes
      .slice(0, 2)
      .map((t) => LINKED_TYPE_LABEL[t] || t.toLowerCase());
    return `Terkait ${item.linkedEntitiesCount} entitas (${names.join(' & ')})`;
  }
  return `Terkait ${item.linkedEntitiesCount} entitas`;
}

export function ScamDirectoryBrowser({ initialData }: { initialData: ScamDirectoryResponse }) {
  const [data, setData] = useState<ScamDirectoryResponse>(initialData);
  const [activeType, setActiveType] = useState<string>(initialData.type || 'all');
  const [queryInput, setQueryInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function fetchDirectory(nextType: string, nextQuery: string, nextOffset = 0) {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        type: nextType,
        limit: '25',
        offset: String(nextOffset),
      });
      if (nextQuery.trim()) params.set('q', nextQuery.trim());
      const res = await fetch(`/api/v1/public/scam-directory?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError('Gagal memuat daftar laporan. Silakan coba kembali.');
        return;
      }
      const json = (await res.json()) as ScamDirectoryResponse;
      setData(json);
    } catch {
      setError('Tidak dapat terhubung ke server direktori.');
    } finally {
      setLoading(false);
    }
  }

  function handleTabClick(tabId: string) {
    setActiveType(tabId);
    void fetchDirectory(tabId, queryInput, 0);
  }

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    void fetchDirectory(activeType, queryInput, 0);
  }

  function handleReset() {
    setQueryInput('');
    void fetchDirectory(activeType, '', 0);
  }

  const fmt = new Intl.NumberFormat('id-ID');
  const isCommunityTabEmpty =
    (activeType === 'bank_account' || activeType === 'phone') && data.items.length === 0 && !loading;

  return (
    <div className="stack">
      <section className="paper-card stack" aria-label="Pencarian cepat direktori laporan">
        <form onSubmit={handleSearch} className="stack" style={{ gap: '0.75rem' }}>
          <label className="field">
            <span>Cek Nomor Rekening / WhatsApp Penuh (dicocokkan via hash HMAC-SHA256) atau Cari Nama Entitas / Domain</span>
            <input
              type="text"
              maxLength={160}
              autoComplete="off"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Contoh: 081234567890, BCA 1234567890, atau nama entitas / domain..."
            />
          </label>
          <div className="form-actions">
            <button className="btn" type="submit" disabled={loading}>
              {loading ? 'Mencari…' : 'Cek / Cari Direktori'}
            </button>
            {queryInput && (
              <button className="btn secondary" type="button" onClick={handleReset} disabled={loading}>
                Reset
              </button>
            )}
            <Link className="btn secondary" href="/check">
              Cek Pra-Transfer &amp; QRIS
            </Link>
          </div>
          {data.queryMatchedByHash && (
            <p className="note" style={{ margin: 0 }}>
              Hasil dicocokkan langsung dengan hash HMAC-SHA256 dari nomor penuh yang Anda ketik (data mentah tidak pernah disimpan atau ditampilkan ke publik).
            </p>
          )}
        </form>
      </section>

      <div className="modes" role="tablist" aria-label="Filter tipe entitas">
        {TABS.map((tab) => {
          const count = data.countsByType[tab.id as keyof ScamDirectoryResponse['countsByType']] ?? 0;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeType === tab.id}
              aria-pressed={activeType === tab.id}
              onClick={() => handleTabClick(tab.id)}
            >
              {tab.label} ({fmt.format(count)})
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="note problem">
          {error}
        </p>
      )}

      {isCommunityTabEmpty ? (
        <section className="paper-card stack" aria-label="Belum ada laporan terverifikasi pada segmen ini">
          <p className="eyebrow">Transparansi Data Jujur</p>
          <h2>Belum ada laporan {activeType === 'bank_account' ? 'rekening bank' : 'nomor WhatsApp/HP'} terverifikasi pada filter ini</h2>
          <p className="muted">
            SELIDIKI tidak pernah mengarang atau men-scrape nomor rekening maupun WhatsApp fiktif. Setiap laporan komunitas hanya tampil setelah melalui tinjauan moderasi dan disamarkan sesuai UU PDP No. 27/2022.
          </p>
          <p className="note" style={{ margin: 0 }}>
            <strong>Belum ada laporan tercatat — tetap waspada.</strong> Bila Anda menerima indikasi penipuan, bantu lindungi masyarakat lain atau periksa kanal resmi pemerintah.
          </p>
          <div className="form-actions">
            <Link href="/lapor" className="btn">
              Laporkan Rekening / WA Terindikasi Penipuan
            </Link>
            <a
              href="https://cekrekening.id"
              target="_blank"
              rel="noopener noreferrer"
              className="btn secondary"
            >
              CekRekening.id (Komdigi) ↗
            </a>
            <a
              href="https://iasc.ojk.go.id"
              target="_blank"
              rel="noopener noreferrer"
              className="btn secondary"
            >
              IASC OJK ↗
            </a>
          </div>
        </section>
      ) : data.items.length === 0 ? (
        <section className="paper-card stack">
          <p className="note" style={{ margin: 0 }}>
            <strong>Belum ada laporan tercatat — tetap waspada.</strong> Tidak ditemukan entri yang cocok dengan kata kunci atau filter saat ini.
          </p>
          <div className="form-actions">
            <Link href="/lapor" className="btn">
              Ajukan Laporan Komunitas
            </Link>
            <Link href="/check" className="btn secondary">
              Pindai Pesan / Tautan di SELIDIKI Check
            </Link>
          </div>
        </section>
      ) : (
        <section className="stack" aria-label="Daftar laporan terkurasi">
          <p className="muted" style={{ margin: 0 }}>
            Menampilkan {fmt.format(data.items.length)} dari {fmt.format(data.total)} entri terkurasi / terverifikasi.
          </p>
          <div className="stack">
            {data.items.map((item) => {
              const linkedSummary = formatLinkedSummary(item);
              return (
                <article key={item.id} className="paper-card stack" style={{ gap: '0.5rem' }}>
                  <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div className="stack" style={{ gap: '0.2rem' }}>
                      <strong className="mono" style={{ fontSize: '1.05rem', wordBreak: 'break-word' }}>
                        {item.maskedValue}
                      </strong>
                      <span className="muted" style={{ fontSize: '0.9rem' }}>
                        {item.statusLabel}
                      </span>
                    </div>
                    <div className="inline" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
                      <span className="pill">{TYPE_BADGE[item.entityType] || item.entityType}</span>
                      <span className="pill">{SOURCE_BADGE[item.source] || item.source}</span>
                    </div>
                  </div>
                  <div className="inline" style={{ flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.9rem' }}>
                    <span>Kategori: <strong>{item.categoryLabel}</strong></span>
                    <span>Laporan: <strong>{fmt.format(item.reportsCount)}</strong></span>
                    <span>Velocity 24j: <strong>{fmt.format(item.velocity24h)}</strong></span>
                    <span>Skor indikasi: <strong>{item.riskScore}/100</strong></span>
                    {linkedSummary && <span className="pill">{linkedSummary}</span>}
                    <span className="muted">Diperbarui: {formatDate(item.updatedAt)}</span>
                  </div>
                  <div className="form-actions">
                    <Link href="/sanggah" className="btn secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.88rem' }}>
                      Ajukan Sanggahan
                    </Link>
                    <Link href="/lapor" className="btn secondary" style={{ padding: '0.35rem 0.75rem', fontSize: '0.88rem' }}>
                      Tambah Laporan Terkait
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
          {data.total > data.offset + data.items.length && (
            <div>
              <button
                type="button"
                className="btn secondary"
                disabled={loading}
                onClick={() => void fetchDirectory(activeType, queryInput, data.offset + data.limit)}
              >
                {loading ? 'Memuat…' : 'Muat halaman berikutnya'}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
