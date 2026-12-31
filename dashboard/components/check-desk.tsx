'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, errorText, prefill } from '@/lib/client';
import {
  disclaimer,
  riskNames,
  type Analysis,
  type CheckResult,
  type EntityInput,
  type UniversalSearchResult,
} from '@/lib/contracts';
import { matchEntity } from '@/lib/match-entities';
import {
  appendMaskedHistory,
  loadMaskedHistory,
  maskDisplayForStorage,
  normalizeAccountDigits,
  normalizeIndonesianPhone,
  parseCheckUrlParams,
  RECENT_HISTORY_KEY,
  type MaskedHistoryItem,
  type QuickCheckMode,
} from '@/lib/pwa-install';
import { takeQuickCheck } from '@/lib/quick-check';
import { BankPicker } from './bank-picker';
import { PreTransferPanel } from './pre-transfer-panel';
import { QrisScannerPanel } from './qris-scanner-panel';
import { RecentChecks } from './recent-checks';
import { Bar, disputeNames, levels, RiskNotice, RiskSummary, stateClass } from './risk';
import { SocialEngineeringCard } from './social-engineering-card';
import { LookupExtras } from './support-tip-banner';

const demos = [
  ['Undangan APK', 'Undangan nikah terlampir undangan.apk. Hubungi +6281100000001 bila perlu.'],
  ['Uang muka barang', 'Barang masih ada. Wajib DP dulu, tidak bisa COD. Transfer ke BCA 0000000007.'],
  ['Permintaan OTP', 'Untuk membatalkan transaksi, sebutkan kode OTP. Jangan tunggu sampai akun Anda diblokir.'],
];

const signalNames: Record<string, string> = {
  APK_MALWARE_LURE: 'Lampiran APK',
  OTP_PIN_REQUEST: 'Permintaan OTP atau PIN',
  PHISHING_LINK: 'Tautan pengelabuan',
  FAKE_PRIZE: 'Hadiah tidak terverifikasi',
  NON_ESCROW_DP_PRESSURE_COD_REFUSAL: 'Desakan uang muka / penolakan COD',
  URGENCY_IMPERSONATION: 'Tekanan waktu atau penyamaran',
  BRAND_IMPERSONATION: 'Penyamaran domain merek resmi (Impersonation)',
  EXTERNAL_URL_REPUTATION: 'Reputasi tautan eksternal',
  DOMAIN_VERY_NEW: 'Domain sangat baru didaftarkan',
  DOMAIN_NEW: 'Domain baru didaftarkan (≤ 30 hari)',
  DOMAIN_RECENT: 'Domain relatif baru (31–90 hari)',
  GOOGLE_WEB_RISK_THREAT: 'Sinyal Google Web Risk (advisory real-time)',
  URLSCAN_PUBLIC_MALICIOUS: 'Verdict berbahaya pada URLScan.io (domain search)',
  SHORTENER_REDIRECT_TARGET: 'Pengalihan tautan pendek terungkap',
  SSRF_BLOCKED_TARGET: 'Alamat lokal/privat diblokir otomatis',
};

const DETECTED_TYPE_LABELS: Record<UniversalSearchResult['detectedType'], string> = {
  URL_DOMAIN: 'Tautan / Domain',
  ILLEGAL_ENTITY: 'Nama Entitas / Pinjol (OJK)',
  PHONE: 'Nomor Telepon / WA',
  BANK_ACCOUNT: 'Rekening Bank / E-Wallet',
  MESSAGE: 'Analisis Teks Pesan',
};

type CheckDeskProps = {
  initialQuery?: string;
  initialMode?: string;
  shareTitle?: string;
  shareText?: string;
  shareUrl?: string;
};

type DeskTab = QuickCheckMode | 'pretransfer' | 'qris';

export function CheckDesk({
  initialQuery = '',
  initialMode = '',
  shareTitle = '',
  shareText = '',
  shareUrl = '',
}: CheckDeskProps = {}) {
  const [mode, setMode] = useState<DeskTab>('auto');
  const [universalInput, setUniversalInput] = useState('');
  const [bankCode, setBankCode] = useState('BCA');
  const [accountNumber, setAccountNumber] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [chat, setChat] = useState('');
  const [shareBanner, setShareBanner] = useState('');
  const [pasteStatus, setPasteStatus] = useState('');

  const [checked, setChecked] = useState<{ result: CheckResult; input: EntityInput }>();
  const [analysis, setAnalysis] = useState<{ result: Analysis; text: string }>();
  const [universalResult, setUniversalResult] = useState<UniversalSearchResult>();
  const [recentHistory, setRecentHistory] = useState<MaskedHistoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');

  function persistMasked(entry: {
    detectedType: string;
    maskedDisplay: string;
    bankCode?: string | null;
    riskLabel: string;
    riskScore: number;
    fallbackMode: QuickCheckMode;
  }) {
    const maskedDisplay = maskDisplayForStorage({
      detectedType: entry.detectedType,
      maskedDisplay: entry.maskedDisplay,
      bankCode: entry.bankCode,
    });
    if (!maskedDisplay) return;
    const itemMode: QuickCheckMode =
      entry.detectedType === 'BANK_ACCOUNT'
        ? 'rekening'
        : entry.detectedType === 'PHONE'
          ? 'phone'
          : entry.detectedType === 'URL_DOMAIN'
            ? 'url'
            : entry.fallbackMode;
    setRecentHistory((prev) => {
      const next = appendMaskedHistory(prev, {
        mode: itemMode,
        maskedDisplay,
        bankCode: entry.bankCode || undefined,
        riskLabel: entry.riskLabel,
        riskScore: entry.riskScore,
      });
      try {
        localStorage.setItem(RECENT_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }

  function clearHistory() {
    setRecentHistory([]);
    try {
      localStorage.removeItem(RECENT_HISTORY_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  async function runUniversal(rawQuery: string, usedMode: QuickCheckMode = mode === 'qris' || mode === 'pretransfer' ? 'auto' : mode) {
    const clean = rawQuery.trim();
    if (!clean) return;
    setBusy(true);
    setError('');
    setCopyStatus('');
    setChecked(undefined);
    setAnalysis(undefined);
    setUniversalResult(undefined);
    try {
      const res = await api<UniversalSearchResult>('search/universal', 'POST', { query: clean });
      setUniversalResult(res);
      persistMasked({
        detectedType: res.detectedType,
        maskedDisplay: res.entity?.maskedDisplay || res.queryDisplay,
        bankCode: res.entity?.bankCode,
        riskLabel: res.risk.label,
        riskScore: res.risk.score,
        fallbackMode: usedMode,
      });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function runScan(text: string) {
    const clean = text.trim();
    if (!clean) return;
    setBusy(true);
    setAnalysis(undefined);
    setChecked(undefined);
    setUniversalResult(undefined);
    setError('');
    try {
      const res = await api<Analysis>('scam/analyze', 'POST', { text: clean, source: 'chat' });
      setAnalysis({ result: res, text: clean });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function checkEntity(entity: EntityInput) {
    setBusy(true);
    setChecked(undefined);
    setAnalysis(undefined);
    setUniversalResult(undefined);
    setError('');
    setCopyStatus('');
    try {
      const res = await api<CheckResult>('entity/check', 'POST', entity);
      setChecked({ result: res, input: entity });
      persistMasked({
        detectedType: res.entity.type,
        maskedDisplay: res.entity.maskedDisplay,
        bankCode: res.entity.bankCode || entity.bankCode,
        riskLabel: res.risk.label,
        riskScore: res.risk.score,
        fallbackMode: entity.type === 'BANK_ACCOUNT' ? 'rekening' : 'phone',
      });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    try {
      setRecentHistory(loadMaskedHistory(localStorage.getItem(RECENT_HISTORY_KEY)));
    } catch {
      // Ignore storage read errors
    }

    const draft = takeQuickCheck();
    if (draft) {
      if ('text' in draft) {
        setMode('url');
        setChat(draft.text);
        if (draft.autoScan) void runScan(draft.text);
      } else {
        if (draft.entity.type === 'BANK_ACCOUNT') {
          setMode('rekening');
          setBankCode(draft.entity.bankCode || 'BCA');
          setAccountNumber(normalizeAccountDigits(draft.entity.value));
        } else {
          setMode('phone');
          setPhoneNumber(draft.entity.value);
        }
        if (draft.autoCheck) void checkEntity(draft.entity);
      }
      return;
    }

    const normalizedInitialMode = initialMode.trim().toLowerCase();
    if (normalizedInitialMode === 'qris' || normalizedInitialMode === 'qr') {
      setMode('qris');
      setShareBanner('');
      return;
    }
    if (normalizedInitialMode === 'pretransfer' || normalizedInitialMode === 'pra-transfer') {
      setMode('pretransfer');
      setShareBanner('');
      return;
    }

    const parsed = parseCheckUrlParams({
      mode: initialMode,
      q: initialQuery,
      title: shareTitle,
      text: shareText,
      url: shareUrl,
    });

    setMode(parsed.mode);
    if (parsed.fromShareTarget && parsed.combinedQuery) {
      setShareBanner('Konten diterima dari fitur Bagikan (Share). Periksa isian di bawah lalu ketuk tombol cek.');
    } else {
      setShareBanner('');
    }

    if (parsed.bankCode) setBankCode(parsed.bankCode);
    if (parsed.accountNumber) setAccountNumber(parsed.accountNumber);
    if (parsed.phoneNumber) setPhoneNumber(parsed.phoneNumber);
    if (parsed.combinedQuery) {
      setUniversalInput(parsed.combinedQuery);
      if (parsed.mode === 'url') {
        setChat(parsed.combinedQuery);
      }
    }
  }, [initialMode, initialQuery, shareText, shareTitle, shareUrl]);

  async function handlePaste(target: QuickCheckMode) {
    setPasteStatus('');
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setPasteStatus('Browser membatasi tempel otomatis. Tekan lama pada kolom lalu pilih Tempel.');
      return;
    }
    try {
      const raw = await navigator.clipboard.readText();
      const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!cleaned) {
        setPasteStatus('Clipboard kosong.');
        return;
      }
      if (target === 'rekening') {
        const digits = normalizeAccountDigits(cleaned);
        if (!digits) {
          setPasteStatus('Tidak ada angka rekening pada clipboard.');
          return;
        }
        setAccountNumber(digits);
        setPasteStatus(`Nomor rekening ditempel (${digits.length} digit).`);
      } else if (target === 'phone') {
        const parsed = normalizeIndonesianPhone(cleaned);
        setPhoneNumber(parsed.valid ? parsed.display : cleaned.slice(0, 32));
        setPasteStatus(parsed.valid ? 'Nomor HP ditempel & siap diperiksa.' : 'Teks ditempel — periksa format nomor Indonesia.');
      } else if (target === 'url') {
        setChat(cleaned.slice(0, 10000));
        setPasteStatus('Pesan/tautan ditempel dari clipboard.');
      } else {
        setUniversalInput(cleaned.slice(0, 10000));
        setPasteStatus('Teks ditempel dari clipboard.');
      }
    } catch {
      setPasteStatus('Izin clipboard ditolak. Silakan tempel manual pada kolom input.');
    }
  }

  function submitRekening(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const digits = normalizeAccountDigits(accountNumber);
    if (digits.length < 6 || digits.length > 20) {
      setError('Nomor rekening harus terdiri dari 6–20 digit angka.');
      return;
    }
    void checkEntity({ type: 'BANK_ACCOUNT', value: digits, bankCode });
  }

  function submitPhone(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const phone = normalizeIndonesianPhone(phoneNumber);
    if (!phone.valid || !phone.canonical) {
      setError(phone.hint);
      return;
    }
    void checkEntity({ type: 'PHONE', value: phone.canonical });
  }

  function submitAuto(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runUniversal(universalInput, 'auto');
  }

  function submitChatOrLink(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = chat.trim();
    if (!trimmed) return;
    const isSingleUrlOrDomain =
      !/\s/.test(trimmed) &&
      (/^(?:https?:\/\/|hxxps?:\/\/|www\.)/i.test(trimmed) ||
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(trimmed));
    if (isSingleUrlOrDomain) {
      void runUniversal(trimmed, 'url');
    } else {
      void runScan(trimmed);
    }
  }

  async function copyChecked() {
    if (!checked) return;
    const r = checked.result;
    const summary = `SELIDIKI Check — ${r.entity.maskedDisplay}\nSkor: ${r.risk.score}/100 · ${riskNames[r.risk.label]}\n${r.risk.displayMessage}\n${disclaimer}\nAjukan Sanggahan / Koreksi: ${location.origin}/sanggah`;
    try {
      await navigator.clipboard.writeText(summary);
      setCopyStatus('Ringkasan siap ditempel ke WhatsApp.');
    } catch {
      setCopyStatus('Tidak dapat menyalin otomatis. Salin teks hasil secara manual.');
    }
  }

  const phoneState = normalizeIndonesianPhone(phoneNumber);
  const accountDigits = normalizeAccountDigits(accountNumber);

  return (
    <div className="desk">
      <section className="paper-card stack" aria-label="Alat pemeriksaan">
        {shareBanner && (
          <p className="note" role="status">
            <strong>Share Target aktif:</strong> {shareBanner}
          </p>
        )}

        <div className="modes check-mode-tabs" role="group" aria-label="Mode pemeriksaan">
          <button
            type="button"
            disabled={busy}
            aria-pressed={mode === 'auto'}
            onClick={() => {
              setMode('auto');
              setError('');
              setPasteStatus('');
            }}
          >
            Semua (Auto)
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={mode === 'rekening'}
            onClick={() => {
              setMode('rekening');
              setError('');
              setPasteStatus('');
            }}
          >
            No. Rekening
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={mode === 'phone'}
            onClick={() => {
              setMode('phone');
              setError('');
              setPasteStatus('');
            }}
          >
            No. HP
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={mode === 'url'}
            onClick={() => {
              setMode('url');
              setError('');
              setPasteStatus('');
            }}
          >
            Link / Pindai Teks Chat
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={mode === 'pretransfer'}
            onClick={() => {
              setMode('pretransfer');
              setError('');
              setPasteStatus('');
              setChecked(undefined);
              setAnalysis(undefined);
              setUniversalResult(undefined);
            }}
          >
            Cek Pra-Transfer
          </button>
          <button
            type="button"
            disabled={busy}
            aria-pressed={mode === 'qris'}
            onClick={() => {
              setMode('qris');
              setError('');
              setPasteStatus('');
              setChecked(undefined);
              setAnalysis(undefined);
              setUniversalResult(undefined);
            }}
          >
            Scan QR / QRIS
          </button>
        </div>

        {mode === 'pretransfer' && <PreTransferPanel />}

        {mode === 'qris' && <QrisScannerPanel />}

        {mode === 'auto' && (
          <form className="stack" onSubmit={submitAuto}>
            <h2>Cek Universal (Auto Deteksi)</h2>
            <label className="field">
              Nomor rekening, nomor HP, link/domain, nama pinjol/investasi, atau pesan
              <textarea
                required
                rows={4}
                maxLength={10000}
                value={universalInput}
                onChange={(e) => {
                  setUniversalInput(e.target.value);
                  setUniversalResult(undefined);
                }}
                placeholder="Contoh: BCA 1234567890 · 081234567890 · dana-kaget-klaim.xyz · Smart Wallet · atau tempel pesan chat"
              />
            </label>
            <div className="form-actions">
              <button className="btn accent" type="submit" disabled={busy}>
                {busy ? 'Memeriksa…' : 'Cek Sekarang'}
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => void handlePaste('auto')}
              >
                Tempel dari Clipboard
              </button>
            </div>
          </form>
        )}

        {mode === 'rekening' && (
          <form className="stack" onSubmit={submitRekening}>
            <h2>Cek Nomor Rekening Bank &amp; E-Wallet</h2>
            <BankPicker
              value={bankCode}
              onChange={(next) => {
                setBankCode(next);
                setChecked(undefined);
              }}
              idPrefix="desk-bank"
            />
            <label className="field">
              Nomor rekening atau Virtual Account ({bankCode})
              <input
                required
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={28}
                placeholder="Masukkan nomor rekening (spasi/strip otomatis dibersihkan)"
                value={accountNumber}
                onChange={(e) => {
                  setAccountNumber(normalizeAccountDigits(e.target.value));
                  setChecked(undefined);
                }}
              />
            </label>
            <p className={`format-hint${accountDigits.length >= 6 && accountDigits.length <= 20 ? ' is-valid' : ''}`}>
              {accountDigits.length === 0
                ? 'Masukkan 6–20 digit angka rekening. Data di-hash HMAC-SHA256.'
                : accountDigits.length >= 6 && accountDigits.length <= 20
                  ? `Format siap dicek: ${bankCode} · ${accountDigits.length} digit`
                  : `Panjang saat ini ${accountDigits.length} digit (wajib 6–20 digit).`}
            </p>
            <div className="form-actions">
              <button className="btn accent" type="submit" disabled={busy}>
                {busy ? 'Memeriksa…' : 'Cek Indikasi Risiko'}
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => void handlePaste('rekening')}
              >
                Tempel Nomor
              </button>
            </div>
          </form>
        )}

        {mode === 'phone' && (
          <form className="stack" onSubmit={submitPhone}>
            <h2>Cek Nomor HP / WhatsApp</h2>
            <label className="field">
              Nomor HP atau WhatsApp
              <input
                required
                type="tel"
                inputMode="tel"
                autoComplete="off"
                maxLength={24}
                placeholder="Contoh: 0812-3456-7890 atau +62812…"
                value={phoneNumber}
                onChange={(e) => {
                  setPhoneNumber(e.target.value);
                  setChecked(undefined);
                }}
              />
            </label>
            <p className={`format-hint${phoneState.valid ? ' is-valid' : ''}`}>
              {phoneState.hint}
            </p>
            <div className="form-actions">
              <button className="btn accent" type="submit" disabled={busy}>
                {busy ? 'Memeriksa…' : 'Cek Nomor HP'}
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => void handlePaste('phone')}
              >
                Tempel Nomor
              </button>
            </div>
          </form>
        )}

        {mode === 'url' && (
          <form className="stack" onSubmit={submitChatOrLink}>
            <h2>Cek Link / Pindai Teks Chat</h2>
            <label className="field">
              Isi pesan WhatsApp, Marketplace, OLX, atau SMS
              <textarea
                required
                rows={7}
                maxLength={10000}
                value={chat}
                onChange={(e) => {
                  setChat(e.target.value);
                  setAnalysis(undefined);
                  setUniversalResult(undefined);
                }}
                placeholder="Tempel tautan/domain atau pesan chat di sini. Hapus OTP, PIN, dan informasi yang tidak diperlukan."
              />
            </label>
            <div className="inline" aria-label="Contoh pesan">
              {demos.map(([name, text]) => (
                <button
                  key={name}
                  type="button"
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => {
                    setChat(text);
                    setAnalysis(undefined);
                    setUniversalResult(undefined);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="form-actions">
              <button className="btn accent" type="submit" disabled={busy}>
                {busy ? 'Memindai…' : 'Pindai pesan'}
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => void handlePaste('url')}
              >
                Tempel dari Clipboard
              </button>
            </div>
          </form>
        )}

        {pasteStatus && (
          <p className="note" role="status" aria-live="polite">
            {pasteStatus}
          </p>
        )}
        {error && (
          <p className="note problem" role="alert">
            {error}
          </p>
        )}

        <RecentChecks
          items={recentHistory}
          onClear={clearHistory}
          onSelectMode={(nextMode, nextBank) => {
            setMode(nextMode);
            if (nextBank) setBankCode(nextBank);
          }}
        />

        <p className="muted text-sm">
          Hanya masukkan informasi yang diperlukan. Jangan kirim kode verifikasi, OTP, PIN, atau kata sandi.
        </p>
      </section>

      {checked ? (
        <section
          className={`paper-card stack result state ${stateClass(checked.result.risk.label)}`}
          aria-live="polite"
        >
          <div>
            <p className="eyebrow">Hasil pemeriksaan</p>
            <h2 className="mono">{checked.result.entity.maskedDisplay}</h2>
          </div>
          {checked.result.entity.type === 'BANK_ACCOUNT' && (
            <p>
              <span className="pill">Validasi Nama Rekening</span>{' '}
              {checked.result.entity.nameValidated === true
                ? checked.result.entity.accountHolderName
                : 'Nama rekening belum tervalidasi.'}
            </p>
          )}
          <RiskSummary risk={checked.result.risk} />
          {checked.result.entity.source === 'social_public_x' && (
            <aside className="note warning" aria-label="Keterangan sumber laporan media sosial">
              <p>
                <span className="pill">Laporan Publik Media Sosial</span>{' '}
                <strong>Pernah disebut di beberapa laporan publik media sosial — belum terverifikasi resmi.</strong>
              </p>
              <p className="text-sm muted">
                Sinyal ini berasal dari beberapa laporan publik media sosial (minimal 3 akun berbeda) dan belum diverifikasi resmi.{' '}
                <Link
                  href="/sanggah"
                  className="text-link"
                  onClick={() => prefill('/sanggah', checked.input)}
                >
                  Ajukan Sanggahan ↗
                </Link>
              </p>
            </aside>
          )}
          <LookupExtras result={checked.result} />
          <div className="stack divider">
            <h3>Rincian Skor</h3>
            {(
              [
                ['base', 'Skor dasar'],
                ['content', 'Isi pesan'],
                ['reports', 'Laporan'],
                ['velocity', 'Lonjakan'],
              ] as const
            ).map(([key, name]) => (
              <Bar key={key} name={name} value={checked.result.risk.breakdown[key]} />
            ))}
          </div>
          <div className="stack divider">
            <h3>Sinyal Lonjakan</h3>
            <p>
              {checked.result.velocity.reportsLast1h} laporan · 1 jam /{' '}
              {checked.result.velocity.reportsLast24h} laporan · 24 jam
            </p>
            <p>
              Tingkat: {levels[checked.result.velocity.level] || 'Belum tersedia'} · Tren:{' '}
              {levels[checked.result.velocity.trend] || 'Belum tersedia'}
            </p>
            {checked.result.velocity.isAnomalous && (
              <p className="note warning">
                Aktivitas pelaporan tidak biasa. Periksa konteks sebelum mengambil keputusan.
              </p>
            )}
          </div>
          <div className="stack divider">
            <h3>Tingkat Keyakinan</h3>
            <Bar
              name={levels[checked.result.confidence.level] || 'Keyakinan'}
              value={Math.round(checked.result.confidence.score * 100)}
            />
            <p>
              {checked.result.confidence.factors.uniqueReporters} pelapor unik ·{' '}
              {checked.result.confidence.factors.uniqueProvinces} provinsi
            </p>
            {checked.result.confidence.factors.botPenaltyApplied && (
              <p className="note warning">
                Tingkat keyakinan disesuaikan karena pola pelaporan yang tidak biasa.
              </p>
            )}
          </div>
          {disputeNames[checked.result.disputeStatus] && (
            <p className="note warning">
              <strong>Status Sanggahan:</strong> {disputeNames[checked.result.disputeStatus]}
            </p>
          )}
          <RiskNotice onCorrect={() => prefill('/sanggah', checked.input)} />
          <div className="form-actions">
            <Link className="btn" href="/lapor" onClick={() => prefill('/lapor', checked.input)}>
              Laporkan Dugaan Penipuan
            </Link>
            <Link className="btn secondary" href="/sanggah" onClick={() => prefill('/sanggah', checked.input)}>
              Ajukan Sanggahan
            </Link>
            <button type="button" className="btn secondary" onClick={() => void copyChecked()}>
              Salin Ringkasan
            </button>
          </div>
          <span role="status">{copyStatus}</span>
        </section>
      ) : analysis ? (
        <section
          className={`paper-card stack result state ${stateClass(analysis.result.risk.label)}`}
          aria-live="polite"
        >
          <div>
            <p className="eyebrow">Hasil pemindaian</p>
            <h2>Indikasi dari isi pesan</h2>
          </div>
          <RiskSummary risk={analysis.result.risk} />
          <SocialEngineeringCard
            tactics={analysis.result.tactics}
            nextSteps={analysis.result.nextSteps}
            officialEscalationLinks={analysis.result.officialEscalationLinks}
            showDisputeLink
          />
          <LookupExtras result={analysis.result} />
          <div className="divider">
            <h3>Tanda yang terdeteksi</h3>
            {analysis.result.signals.length ? (
              <ul className="signal-list">
                {analysis.result.signals.map((s) => (
                  <li key={s.code}>
                    <strong>
                      {signalNames[s.code] || 'Pola mencurigakan'} · +{s.weight}
                    </strong>
                    <p>{s.explanation}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Tidak ada pola yang cocok pada teks ini.</p>
            )}
          </div>
          <div className="stack divider">
            <h3>Nomor dan rekening dalam pesan</h3>
            {analysis.result.extractedEntities.length ? (
              analysis.result.extractedEntities.map((entity, i) => {
                const matched = matchEntity(analysis.text, entity);
                return (
                  <div className="inline" key={`${entity.maskedDisplay}-${i}`}>
                    <strong className="mono">{entity.maskedDisplay}</strong>
                    {matched ? (
                      <button
                        type="button"
                        className="btn secondary"
                        disabled={busy}
                        onClick={() => {
                          if (matched.type === 'BANK_ACCOUNT') {
                            setMode('rekening');
                            setBankCode(matched.bankCode || 'BCA');
                            setAccountNumber(normalizeAccountDigits(matched.value));
                          } else {
                            setMode('phone');
                            setPhoneNumber(matched.value);
                          }
                          void checkEntity(matched);
                        }}
                      >
                        Cek Entitas Ini
                      </button>
                    ) : (
                      <span className="muted">Nomor tidak dapat dicocokkan. Periksa secara manual.</span>
                    )}
                  </div>
                );
              })
            ) : (
              <p>Tidak ada nomor atau rekening yang dikenali.</p>
            )}
          </div>
          <RiskNotice />
        </section>
      ) : universalResult ? (
        <section
          className={`paper-card stack result state ${stateClass(universalResult.risk.label)}`}
          aria-live="polite"
        >
          <div>
            <p className="eyebrow">
              Hasil Cek · {DETECTED_TYPE_LABELS[universalResult.detectedType]}
            </p>
            <h2 className="mono">{universalResult.queryDisplay}</h2>
          </div>
          <RiskSummary risk={universalResult.risk} />
          {universalResult.urlShield && (universalResult.urlShield.ssrfBlocked || universalResult.urlShield.finalDomain || universalResult.urlShield.domainAgeDays !== null || universalResult.urlShield.realtimeFlags.length > 0) && (
            <aside className="note" aria-label="Sinyal verifikasi tautan real-time">
              <div className="inline">
                {universalResult.urlShield.ssrfBlocked && (
                  <span className="pill">Diblokir SSRF Guard (Alamat Lokal/Privat)</span>
                )}
                {universalResult.urlShield.isShortener && universalResult.urlShield.finalDomain && (
                  <span className="pill">
                    Tautan pendek → <strong className="mono">{universalResult.urlShield.finalDomain}</strong>
                  </span>
                )}
                {universalResult.urlShield.domainAgeDays !== null && (
                  <span className="pill">
                    Umur domain: {universalResult.urlShield.domainAgeDays.toLocaleString('id-ID')} hari
                    {universalResult.urlShield.domainAgeDays <= 30 ? ' (baru — tingkatkan kewaspadaan)' : ''}
                  </span>
                )}
                {universalResult.urlShield.realtimeFlags.map((flag) => (
                  <span key={flag} className="source-chip">
                    {flag === 'google_web_risk' ? 'Google Web Risk' : flag === 'urlscan_public' ? 'URLScan.io Public' : flag}
                  </span>
                ))}
              </div>
              {universalResult.urlShield.advisoryNotice && (
                <p className="muted text-sm">{universalResult.urlShield.advisoryNotice}</p>
              )}
              {universalResult.urlShield.registeredAt && universalResult.urlShield.domainAgeDays !== null && (
                <p className="muted text-sm">
                  Data registrasi domain ({universalResult.urlShield.rdapSource || 'RDAP publik'}): {universalResult.urlShield.registeredAt.slice(0, 10)}.
                </p>
              )}
            </aside>
          )}
          {(universalResult.entity?.source === 'social_public_x' ||
            universalResult.sourceAttribution.some((src) => src.source === 'social_public_x')) && (
            <aside className="note warning" aria-label="Keterangan sumber laporan media sosial">
              <p>
                <span className="pill">Laporan Publik Media Sosial</span>{' '}
                <strong>Pernah disebut di beberapa laporan publik media sosial — belum terverifikasi resmi.</strong>
              </p>
              <p className="text-sm muted">
                Bukan putusan resmi. Jika informasi ini tidak sesuai,{' '}
                <Link href="/sanggah" className="text-link">
                  ajukan sanggahan melalui /sanggah
                </Link>
                .
              </p>
            </aside>
          )}
          <LookupExtras result={universalResult} />
          <SocialEngineeringCard
            tactics={universalResult.tactics}
            nextSteps={universalResult.nextSteps}
            officialEscalationLinks={universalResult.officialEscalationLinks}
            showDisputeLink
          />
          {universalResult.matches.length > 0 && (
            <div className="stack divider">
              <h3>Kecocokan Indikator ({universalResult.matches.length})</h3>
              <ul className="signal-list">
                {universalResult.matches.map((m) => (
                  <li key={m.id}>
                    <strong>
                      {m.display} · {m.sourceLabel}
                    </strong>
                    <p>
                      {m.categoryLabel} · {m.sourceTypeLabel}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {universalResult.signals.length > 0 && (
            <div className="stack divider">
              <h3>Sinyal Terdeteksi ({universalResult.signals.length})</h3>
              <ul className="signal-list">
                {universalResult.signals.map((s) => (
                  <li key={s.code}>
                    <strong>
                      {signalNames[s.code] || s.code} · +{s.weight}
                    </strong>
                    <p>{s.explanation}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(universalResult.sourceAttribution.length > 0 || universalResult.dataFreshness) && (
            <div className="stack divider">
              {universalResult.sourceAttribution.length > 0 && (
                <div className="inline">
                  <span className="eyebrow">Sumber data:</span>
                  {universalResult.sourceAttribution.map((src) => (
                    <span key={src.source} className="pill">
                      {src.label}
                    </span>
                  ))}
                </div>
              )}
              {universalResult.dataFreshness && (
                <p className="muted text-sm">Pembaruan data: {universalResult.dataFreshness}</p>
              )}
            </div>
          )}
          <RiskNotice />
          <div className="form-actions">
            <Link className="btn" href="/lapor">
              Laporkan Dugaan Penipuan
            </Link>
            <Link className="btn secondary" href="/sanggah">
              Ajukan Sanggahan
            </Link>
          </div>
        </section>
      ) : (
        <aside className="paper-card stack">
          <p className="eyebrow">Panduan sebelum transaksi</p>
          <h2>Jeda. Cek. Verifikasi.</h2>
          <p>
            Konfirmasi identitas melalui kanal resmi. Jangan lanjutkan transfer jika ada desakan atau
            permintaan data rahasia seperti OTP, PIN, atau CVV.
          </p>
          <p className="muted text-sm">
            Tip HP: Pasang SELIDIKI di Layar Utama untuk memakai pintasan Cek Rekening, Cek Nomor HP,
            serta kirim langsung teks/tautan dari WhatsApp lewat tombol Bagikan (Share).
          </p>
          <Link href="/privasi" className="text-link">
            Cara kami menangani data Anda
          </Link>
        </aside>
      )}
    </div>
  );
}
