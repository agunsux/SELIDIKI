'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorText } from '@/lib/client';

type Bank = { lookup_code: string; name: string; short_name?: string; can_lookup: boolean };
type Receipt = { slug: string; verification_code: string; amount_idr: number; instructions: string; contact_url: string | null };
const categories = [['non_escrow_seller','Penjual non-escrow'],['jastip','Jasa titip'],['used_goods','Barang bekas'],['warung_agent','Warung / agen'],['umkm','UMKM']];
const idr = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });

export function SellerApplication() {
  const [banks, setBanks] = useState<Bank[]>([]);
  const [receipt, setReceipt] = useState<Receipt>();
  const [category, setCategory] = useState('non_escrow_seller');
  const [tier, setTier] = useState('seller_6m_49k');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ items: Bank[] }>('public/banks', 'GET', undefined, undefined, controller.signal).then(({items}) => setBanks(items.filter(b => b.can_lookup && b.lookup_code))).catch(() => {
      if (!controller.signal.aborted) setError('Direktori bank tidak tersedia. Muat ulang halaman untuk mencoba lagi.');
    });
    return () => controller.abort();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = Object.fromEntries(form);
    setError(''); setBusy(true);
    try { setReceipt(await api<Receipt>('merchants/apply', 'POST', { ...fields, store_links: String(fields.store_links || '').split(/\r?\n/).map(link => link.trim()).filter(Boolean) })); }
    catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  if (receipt) return <section className="paper-card stack" role="status"><p className="eyebrow">Pengajuan diterima · {receipt.slug}</p><h2>Verifikasi Kepemilikan Rekening (Reverse Penny-Drop)</h2><p>Simpan kode ini untuk konfirmasi: <strong className="mono">{receipt.verification_code}</strong></p><p>{receipt.amount_idr ? `Biaya paket: ${idr.format(receipt.amount_idr)}` : 'Pilot Warung · tanpa biaya'}</p><p>{receipt.instructions}</p>
    {receipt.contact_url ? <a href={receipt.contact_url} className="btn accent" target="_blank" rel="noopener noreferrer">Konfirmasi ke WhatsApp admin</a> : <p>Kontak WhatsApp belum tersedia di halaman ini. <Link href="/developers">Lihat kanal kontak resmi</Link>. Jangan transfer sebelum ada konfirmasi.</p>}</section>;
  return <form className="paper-card stack" onSubmit={submit}>
    <label className="field">Nama usaha / lapak<input name="business_name" required minLength={2} maxLength={120} /></label>
    <label className="field">Slug · selidiki.id/v/<input name="slug" required minLength={3} maxLength={64} pattern="[a-z0-9]+(?:\x2d[a-z0-9]+)*" placeholder="nama-lapak" /></label>
    <div className="pair"><label className="field">Kategori<select name="category" value={category} onChange={e => { setCategory(e.target.value); if (e.target.value !== 'warung_agent' && tier === 'warung_pilot_free') setTier('seller_6m_49k'); }}>{categories.map(([value,label]) => <option value={value} key={value}>{label}</option>)}</select></label>
    <label className="field">Paket<select name="plan_tier" value={tier} onChange={e => setTier(e.target.value)}><option value="seller_6m_49k">Rp 49.000 / 6 bulan</option><option value="seller_12m_99k">Rp 99.000 / tahun</option><option value="warung_pilot_free" disabled={category !== 'warung_agent'}>Pilot Warung &amp; Agen — Gratis</option></select></label></div>
    <label className="field">Tautan lapak (opsional, satu per baris, maksimal lima)<textarea name="store_links" rows={3} maxLength={2564} placeholder="Facebook Marketplace, Instagram, atau Carousell" /></label>
    <label className="field">Nomor WhatsApp resmi<input name="phone" type="tel" required maxLength={32} autoComplete="off" /></label>
    <label className="field">Bank<select name="bank_code" required defaultValue=""><option value="" disabled>Pilih dari direktori SELIDIKI</option>{banks.map(bank => <option key={bank.lookup_code} value={bank.lookup_code}>{bank.short_name || bank.name}</option>)}</select></label>
    <div className="pair"><label className="field">Nomor rekening<input name="account_number" inputMode="numeric" required maxLength={32} autoComplete="off" /></label><label className="field">Nama pemilik rekening<input name="account_holder_name" required minLength={2} maxLength={120} autoComplete="off" /></label></div>
    <div hidden aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
    <p className="muted">Nomor ditampilkan tersamarkan pada profil. Nama pemilik rekening hanya digunakan untuk peninjauan. Baca <Link href="/privacy">kebijakan privasi</Link>.</p>
    {error && <p className="note problem" role="alert">{error}</p>}
    <button className="btn accent" disabled={busy || !banks.length}>{busy ? 'Mengirim…' : 'Kirim pengajuan'}</button>
  </form>;
}