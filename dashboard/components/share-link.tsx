'use client';
import { useState } from 'react';
import { profileQr } from '@/lib/profile-qr';
export function ShareLink({ slug }: { slug: string }) {
  const [status, setStatus] = useState('');
  const url = `https://selidiki.id/v/${slug}`;
  return <div className="stack"><svg width="147" height="147" viewBox="0 0 49 49" role="img" aria-label="Kode QR tautan profil verifikasi" shapeRendering="crispEdges"><rect width="49" height="49" fill="white"/><path fill="black" d={profileQr(url)}/></svg><a className="mono" href={url}>{url}</a><button className="btn" onClick={async () => {
    try {
      await navigator.clipboard.writeText(url); setStatus('Tautan verifikasi disalin.');
    } catch { setStatus('Tidak dapat menyalin otomatis. Salin alamat yang ditampilkan.'); }
  }}>Salin Tautan Verifikasi</button><span role="status">{status}</span></div>;
}