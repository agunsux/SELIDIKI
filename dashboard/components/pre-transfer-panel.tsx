'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, errorText, prefill } from '@/lib/client';
import type { PreTransferResult } from '@/lib/contracts';
import { normalizeAccountDigits, normalizeIndonesianPhone } from '@/lib/pwa-install';
import { BankPicker } from './bank-picker';
import { RiskNotice, RiskSummary, stateClass } from './risk';
import { SocialEngineeringCard } from './social-engineering-card';

export function PreTransferPanel() {
  const [bankCode, setBankCode] = useState('BCA');
  const [accountNumber, setAccountNumber] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [sellerName, setSellerName] = useState('');
  const [contextNote, setContextNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PreTransferResult | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const digits = normalizeAccountDigits(accountNumber);
    if (digits.length < 6 || digits.length > 20) {
      setError('Nomor rekening wajib terdiri dari 6–20 digit angka.');
      return;
    }

    const cleanPhone = phoneNumber.trim();
    if (cleanPhone) {
      const parsedPhone = normalizeIndonesianPhone(cleanPhone);
      if (!parsedPhone.valid || !parsedPhone.canonical) {
        setError(parsedPhone.hint);
        return;
      }
    }

    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await api<PreTransferResult>('check/pre-transfer', 'POST', {
        bankCode,
        accountNumber: digits,
        phoneNumber: cleanPhone || undefined,
        sellerName: sellerName.trim() || undefined,
        contextNote: contextNote.trim() || undefined,
      });
      setResult(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <form className="stack" onSubmit={onSubmit}>
        <h2>Cek Pra-Transfer Terpadu</h2>
        <p className="muted">
          Periksa kombinasi <strong>bank tujuan + nomor rekening + nomor HP/nama penjual</strong> secara bersamaan sebelum mengirim dana.
        </p>

        <BankPicker value={bankCode} onChange={setBankCode} idPrefix="pretransfer-bank" />

        <div className="pair">
          <label className="field">
            Nomor Rekening / VA ({bankCode})
            <input
              required
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={28}
              value={accountNumber}
              onChange={(e) => setAccountNumber(normalizeAccountDigits(e.target.value))}
              placeholder="6–20 digit angka"
            />
          </label>
          <label className="field">
            Nomor HP / WA Penjual (opsional)
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              maxLength={24}
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="Contoh: 0812-3456-7890"
            />
          </label>
        </div>

        <label className="field">
          Nama Penjual / Toko yang Diharapkan (opsional)
          <input
            type="text"
            maxLength={120}
            value={sellerName}
            onChange={(e) => setSellerName(e.target.value)}
            placeholder="Mis. Toko Maju Jaya (dibandingkan secara netral bila validasi aktif)"
          />
        </label>

        <label className="field">
          Cuplikan Chat / Catatan Transaksi (opsional — tanpa OTP/PIN)
          <textarea
            rows={3}
            maxLength={4000}
            value={contextNote}
            onChange={(e) => setContextNote(e.target.value)}
            placeholder="Contoh: Wajib DP dulu, tidak bisa COD, transfer sekarang sebelum stok habis…"
          />
        </label>

        <div className="form-actions">
          <button className="btn accent" type="submit" disabled={busy}>
            {busy ? 'Memeriksa…' : 'Cek Pra-Transfer Sekarang'}
          </button>
        </div>

        {error && (
          <p className="note problem" role="alert">
            {error}
          </p>
        )}
      </form>

      {result && (
        <section className={`paper-card stack result state ${stateClass(result.risk.label)}`} aria-live="polite">
          <div>
            <p className="eyebrow">Hasil Cek Pra-Transfer Terpadu</p>
            <h3 className="mono">{result.bankAccount.maskedDisplay}</h3>
            {result.phone && (
              <p className="muted text-sm">
                HP dicek: <span className="mono">{result.phone.maskedDisplay}</span> · Skor HP: {result.phone.riskScore}/100
              </p>
            )}
          </div>

          <RiskSummary risk={result.risk} />

          {result.verifiedSeller && (
            <aside className="note" aria-label="Status Verified Seller">
              <p>
                <span className="pill">Terverifikasi Pilot SELIDIKI</span>{' '}
                <strong>{result.verifiedSeller.businessName}</strong> ({result.verifiedSeller.categoryLabel})
              </p>
              <p className="text-sm muted">
                Nomor/rekening ini cocok dengan penjual pilot terverifikasi.{' '}
                <Link href={`/v/${result.verifiedSeller.slug}`} className="text-link">
                  Buka profil /v/{result.verifiedSeller.slug} ↗
                </Link>
              </p>
            </aside>
          )}

          <div className="note stack">
            <strong>Validasi Nama Pemilik Rekening (Sinyal Netral)</strong>
            <p className="text-sm" style={{ margin: 0 }}>
              {result.accountValidation.configured && result.accountValidation.accountHolderName ? (
                <>
                  Nama tercatat: <strong>{result.accountValidation.accountHolderName}</strong> · Status pencocokan:{' '}
                  <span className="pill">{result.accountValidation.accountNameMatch || 'tercatat'}</span>.{' '}
                </>
              ) : (
                <span className="pill">Adapter belum diaktifkan (Rp 0)</span>
              )}{' '}
              {result.accountValidation.neutralNote}
            </p>
          </div>

          <SocialEngineeringCard
            tactics={result.tactics}
            nextSteps={result.nextSteps}
            officialEscalationLinks={result.officialEscalationLinks}
            showDisputeLink
          />

          <RiskNotice
            onCorrect={() =>
              prefill('/sanggah', {
                type: 'BANK_ACCOUNT',
                bankCode,
                value: normalizeAccountDigits(accountNumber),
              })
            }
          />

          <div className="form-actions">
            <Link
              className="btn"
              href="/lapor"
              onClick={() =>
                prefill('/lapor', {
                  type: 'BANK_ACCOUNT',
                  bankCode,
                  value: normalizeAccountDigits(accountNumber),
                })
              }
            >
              Laporkan Rekening Ini
            </Link>
            <Link
              className="btn secondary"
              href="/sanggah"
              onClick={() =>
                prefill('/sanggah', {
                  type: 'BANK_ACCOUNT',
                  bankCode,
                  value: normalizeAccountDigits(accountNumber),
                })
              }
            >
              Ajukan Sanggahan
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
