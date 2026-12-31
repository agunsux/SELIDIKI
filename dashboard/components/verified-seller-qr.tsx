'use client';

import { useState } from 'react';
import { profileQr } from '@/lib/profile-qr';

export function VerifiedSellerQr({ slug, businessName }: { slug: string; businessName: string }) {
  const [status, setStatus] = useState('');
  const url = `https://selidiki.id/v/${slug}`;
  const pathData = profileQr(url);
  const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" width="490" height="490" viewBox="0 0 49 49" shape-rendering="crispEdges"><rect width="49" height="49" fill="#ffffff"/><path fill="#0f172a" d="${pathData}"/></svg>`;

  function downloadQr() {
    try {
      const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `selidiki-badge-${slug}.svg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
      setStatus('QR Code SVG siap dipasang di bio, katalog, atau toko Anda.');
    } catch {
      setStatus('Gagal mengunduh QR otomatis.');
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Tautan verifikasi berhasil disalin.');
    } catch {
      setStatus('Salin alamat tautan yang tampil secara manual.');
    }
  }

  const waText = `Cek status verifikasi pilot ${businessName} di SELIDIKI: ${url}`;

  return (
    <div className="stack divider">
      <h3>Kode QR &amp; Tautan Verifikasi</h3>
      <div className="inline" style={{ alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
        <svg
          width="160"
          height="160"
          viewBox="0 0 49 49"
          role="img"
          aria-label={`Kode QR profil terverifikasi ${businessName}`}
          shapeRendering="crispEdges"
          style={{ border: '1px solid #cbd5e1', borderRadius: '0.5rem', background: '#fff' }}
        >
          <rect width="49" height="49" fill="white" />
          <path fill="#0f172a" d={pathData} />
        </svg>
        <div className="stack" style={{ flex: 1, minWidth: '200px' }}>
          <p className="muted text-sm" style={{ margin: 0 }}>
            Tunjukkan atau pasang QR Code ini pada bio media sosial, katalog WhatsApp, atau etalase toko Anda. Dibuat 100% lokal tanpa layanan pihak ketiga.
          </p>
          <a className="mono text-link" href={url} style={{ wordBreak: 'break-all' }}>
            {url}
          </a>
          <div className="form-actions">
            <button type="button" className="btn accent" onClick={downloadQr}>
              Unduh QR Code (SVG)
            </button>
            <button type="button" className="btn secondary" onClick={() => void copyLink()}>
              Salin Tautan
            </button>
            <a
              className="btn secondary"
              href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Bagikan ke WhatsApp ↗
            </a>
          </div>
          {status && <span className="text-sm muted" role="status">{status}</span>}
        </div>
      </div>
    </div>
  );
}
