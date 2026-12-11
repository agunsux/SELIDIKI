'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { MerchantLookup, SupportConfig } from '@/lib/contracts';

export function SupportTipBanner({ support }: { support?: SupportConfig }) {
  if (!support?.enabled || !support.url?.startsWith('https://')) return null;
  return <aside className="paper-card stack"><p className="eyebrow">Dukungan sukarela</p><p>Terbantu oleh SELIDIKI? Anda dapat ikut mendukung biaya server. Pemeriksaan tetap gratis.</p><a className="btn secondary" href={support.url} target="_blank" rel="noopener noreferrer">{support.label}</a></aside>;
}

function RiskTip() {
  const [support, setSupport] = useState<SupportConfig>();
  useEffect(() => {
    const controller = new AbortController();
    void api<{ support: SupportConfig }>('public/config', 'GET', undefined, undefined, controller.signal).then(data => setSupport(data.support)).catch(() => {});
    return () => controller.abort();
  }, []);
  return <SupportTipBanner support={support} />;
}

export function LookupExtras({ result }: { result: MerchantLookup & { risk: { label: string; level?: string }; status?: string; impersonation?: object; signals?: { code: string }[] } }) {
  const high = [result.risk.label, result.risk.level].some(level => ['HIGH', 'CRITICAL', 'RISIKO_TINGGI'].includes(level || '')) ||
    ['confirmed_illegal', 'impersonation', 'high_risk'].includes(result.status || '') || !!result.impersonation || result.signals?.some(s => s.code === 'BRAND_IMPERSONATION');
  const merchant = result.verified_merchant;
  return <>{result.merchant_notice && <p className="note">{result.merchant_notice}</p>}
    {!high && merchant && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(merchant.slug) && <aside className="note"><strong>Penjual Terverifikasi SELIDIKI</strong><p>{merchant.business_name} · Belum ada laporan aktif tercatat. Bukan jaminan transaksi.</p><a href={`/toko/${merchant.slug}`}>Lihat profil verifikasi</a></aside>}
    {high && <RiskTip />}</>;
}