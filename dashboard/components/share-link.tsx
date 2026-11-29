'use client';
import { useState } from 'react';
export function ShareLink({ slug }: { slug: string }) {
  const [status, setStatus] = useState('');
  return <div className="stack"><button className="btn" onClick={async () => {
    const url = new URL(`/toko/${encodeURIComponent(slug)}`, location.origin).href;
    try {
      if (navigator.share) await navigator.share({ title:'Verifikasi toko SELIDIKI', url });
      else { await navigator.clipboard.writeText(url); setStatus('Tautan verifikasi disalin.'); }
    } catch (e) { if (!(e instanceof Error && e.name === 'AbortError')) setStatus('Tidak dapat membagikan otomatis. Salin alamat halaman ini.'); }
  }}>Bagikan Tautan Verifikasi</button><span role="status">{status}</span></div>;
}