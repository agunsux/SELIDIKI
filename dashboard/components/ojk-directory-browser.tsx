'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { OjkEntityItem } from '@/lib/ojk-api';

const CATEGORIES = [
  ['', 'Semua Kategori'],
  ['pinjol_ilegal', 'Pinjol Ilegal'],
  ['investasi_ilegal', 'Investasi Ilegal'],
  ['gadai_ilegal', 'Gadai Ilegal'],
] as const;

export function OjkDirectoryBrowser({ items }: { items: OjkEntityItem[] }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category && item.category !== category) return false;
      if (!q) return true;
      const haystack = [item.name, item.slug, item.category_label, ...item.aliases].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query, category]);

  return (
    <section className="paper-card stack" aria-labelledby="ojk-browser-title">
      <div className="form-actions" style={{ justifyContent: 'space-between' }}>
        <div>
          <p className="eyebrow">Pencarian Cepat Direktori OJK</p>
          <h2 id="ojk-browser-title">Daftar Entitas Dihentikan Satgas PASTI ({filtered.length})</h2>
        </div>
        <Link href="/check" className="btn secondary">
          Cek Nomor / Tautan di Meja Cek ↗
        </Link>
      </div>

      <div className="pair">
        <label className="field">
          Cari nama aplikasi, pinjol, atau investasi
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Contoh: Dana Siap, Smart Wallet, GPUCore…"
            maxLength={120}
          />
        </label>
        <div className="field">
          Filter kategori OJK
          <div className="modes" role="group" aria-label="Filter kategori entitas ilegal">
            {CATEGORIES.map(([key, label]) => (
              <button
                key={key || 'all'}
                type="button"
                aria-pressed={category === key}
                onClick={() => setCategory(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="note">
          Tidak ditemukan entitas yang cocok dengan pencarian Anda. Gunakan{' '}
          <Link href={`/check?q=${encodeURIComponent(query.trim())}`} className="text-link">
            SELIDIKI Check
          </Link>{' '}
          atau hubungi Kontak OJK 157 untuk verifikasi resmi.
        </p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nama Entitas</th>
                <th>Kategori</th>
                <th>Status Otoritas</th>
                <th>Periode Rilis</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.slug}>
                  <td>
                    <Link href={`/pinjol-ilegal/${item.slug}`} className="text-link">
                      <strong>{item.name}</strong>
                    </Link>
                    {item.aliases.length > 0 && (
                      <div className="muted" style={{ fontSize: '.8rem' }}>
                        Alias: {item.aliases.join(', ')}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="pill">{item.category_label}</span>
                  </td>
                  <td>
                    <span className="pill state red">{item.status}</span>
                  </td>
                  <td className="mono">{item.release_period}</td>
                  <td>
                    <Link href={`/pinjol-ilegal/${item.slug}`} className="btn secondary">
                      Lihat Status
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
