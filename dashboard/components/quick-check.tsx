'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, errorText } from '@/lib/client';
import type { PublicStats, UniversalSearchResult } from '@/lib/contracts';
import {
  appendMaskedHistory,
  loadMaskedHistory,
  maskDisplayForStorage,
  normalizeAccountDigits,
  normalizeIndonesianPhone,
  RECENT_HISTORY_KEY,
  type MaskedHistoryItem,
  type QuickCheckMode,
} from '@/lib/pwa-install';
import { BankPicker } from './bank-picker';
import { RecentChecks } from './recent-checks';
import { RiskNotice, RiskSummary, stateClass } from './risk';
import { SocialEngineeringCard } from './social-engineering-card';
import { LookupExtras } from './support-tip-banner';

type SpeechRecognitionEventLike = {
  results: ArrayLike<{
    isFinal?: boolean;
    0?: { transcript?: string };
  }>;
};

type SpeechRecognitionErrorEventLike = {
  error?: string;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  }
}

const DETECTED_TYPE_LABELS: Record<UniversalSearchResult['detectedType'], string> = {
  URL_DOMAIN: 'Tautan / Domain',
  ILLEGAL_ENTITY: 'Nama Entitas / Pinjol (OJK)',
  PHONE: 'Nomor Telepon / WA',
  BANK_ACCOUNT: 'Rekening Bank / E-Wallet',
  MESSAGE: 'Analisis Teks Pesan',
};

const SIGNAL_LABELS: Record<string, string> = {
  APK_MALWARE_LURE: 'Indikasi lampiran .APK / undangan palsu',
  OTP_PIN_REQUEST: 'Permintaan OTP, PIN, atau CVV',
  PHISHING_LINK: 'Tautan mencurigakan / pemendek URL',
  THREAT_INTEL_URL_MATCH: 'Kecocokan URL intelijen ancaman publik',
  FAKE_PRIZE: 'Iming-iming hadiah tidak terverifikasi',
  NON_ESCROW_DP_PRESSURE_COD_REFUSAL: 'Desakan DP luar escrow / tolak COD',
  URGENCY_IMPERSONATION: 'Tekanan urgensi / penyamaran pihak resmi',
  BRAND_IMPERSONATION: 'Indikasi penyamaran domain merek resmi (Impersonation)',
  DOMAIN_VERY_NEW: 'Domain sangat baru didaftarkan',
  DOMAIN_NEW: 'Domain baru didaftarkan (≤ 30 hari)',
  DOMAIN_RECENT: 'Domain relatif baru (31–90 hari)',
  GOOGLE_WEB_RISK_THREAT: 'Sinyal Google Web Risk (advisory real-time)',
  URLSCAN_PUBLIC_MALICIOUS: 'Verdict berbahaya pada URLScan.io (domain search)',
  SHORTENER_REDIRECT_TARGET: 'Pengalihan tautan pendek terungkap',
  SSRF_BLOCKED_TARGET: 'Alamat lokal/privat diblokir otomatis',
};

const MODE_TABS: readonly { id: QuickCheckMode; label: string }[] = [
  { id: 'auto', label: 'Semua (Auto)' },
  { id: 'rekening', label: 'No. Rekening' },
  { id: 'phone', label: 'No. HP' },
  { id: 'url', label: 'Link / Chat' },
];

function sanitizeClientText(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 10000);
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Menunggu sinkronisasi perdana';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Baru diperbarui';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'Baru saja diperbarui';
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay} hari lalu`;
}

type QuickCheckProps = {
  stats?: PublicStats | null;
  liveStatsReady?: boolean;
};

export function QuickCheck({ stats = null, liveStatsReady = false }: QuickCheckProps) {
  const [mode, setMode] = useState<QuickCheckMode>('auto');
  const [value, setValue] = useState('');
  const [bankCode, setBankCode] = useState('BCA');
  const [accountNumber, setAccountNumber] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [pasteNotice, setPasteNotice] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [speechSupported, setSpeechSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<UniversalSearchResult>();
  const [recentHistory, setRecentHistory] = useState<MaskedHistoryItem[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const supported =
      typeof window !== 'undefined' &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    setSpeechSupported(supported);
    try {
      setRecentHistory(loadMaskedHistory(localStorage.getItem(RECENT_HISTORY_KEY)));
    } catch {
      // Storage may be unavailable
    }
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, []);

  function saveMaskedHistory(res: UniversalSearchResult, usedMode: QuickCheckMode) {
    const maskedDisplay = maskDisplayForStorage({
      detectedType: res.detectedType,
      maskedDisplay: res.entity?.maskedDisplay || res.queryDisplay,
      bankCode: res.entity?.bankCode || (usedMode === 'rekening' ? bankCode : null),
    });
    if (!maskedDisplay) return;
    const itemMode: QuickCheckMode =
      res.detectedType === 'BANK_ACCOUNT'
        ? 'rekening'
        : res.detectedType === 'PHONE'
          ? 'phone'
          : res.detectedType === 'URL_DOMAIN'
            ? 'url'
            : usedMode;
    setRecentHistory((prev) => {
      const next = appendMaskedHistory(prev, {
        mode: itemMode,
        maskedDisplay,
        bankCode: res.entity?.bankCode || (itemMode === 'rekening' ? bankCode : undefined),
        riskLabel: res.risk.label,
        riskScore: res.risk.score,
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

  async function executeSearch(rawQuery: string, usedMode: QuickCheckMode = mode) {
    const clean = sanitizeClientText(rawQuery);
    if (!clean) return;
    setBusy(true);
    setError('');
    setPasteNotice('');
    setResult(undefined);
    try {
      const res = await api<UniversalSearchResult>('search/universal', 'POST', { query: clean });
      setResult(res);
      saveMaskedHistory(res, usedMode);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === 'rekening') {
      const digits = normalizeAccountDigits(accountNumber);
      if (digits.length < 6 || digits.length > 20) {
        setError('Masukkan nomor rekening 6–20 digit angka tanpa huruf.');
        return;
      }
      void executeSearch(`${bankCode}:${digits}`, 'rekening');
      return;
    }
    if (mode === 'phone') {
      const phone = normalizeIndonesianPhone(phoneInput);
      if (!phone.valid || !phone.canonical) {
        setError(phone.hint);
        return;
      }
      void executeSearch(phone.canonical, 'phone');
      return;
    }
    void executeSearch(value, mode);
  }

  async function handlePaste(target: QuickCheckMode) {
    setPasteNotice('');
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
      setPasteNotice('Browser membatasi tempel otomatis. Tekan lama pada kolom lalu pilih Tempel.');
      return;
    }
    try {
      const raw = await navigator.clipboard.readText();
      const cleaned = sanitizeClientText(raw);
      if (!cleaned) {
        setPasteNotice('Clipboard kosong.');
        return;
      }
      if (target === 'rekening') {
        const digits = normalizeAccountDigits(cleaned);
        if (!digits) {
          setPasteNotice('Tidak ditemukan angka rekening pada clipboard.');
          return;
        }
        setAccountNumber(digits);
        setPasteNotice(`Nomor rekening ditempel (${digits.length} digit).`);
      } else if (target === 'phone') {
        const parsed = normalizeIndonesianPhone(cleaned);
        setPhoneInput(parsed.valid ? parsed.display : cleaned.slice(0, 32));
        setPasteNotice(parsed.valid ? 'Nomor HP ditempel & siap diperiksa.' : 'Teks ditempel — periksa format nomor Indonesia.');
      } else {
        setValue(cleaned);
        setPasteNotice('Teks/tautan ditempel dari clipboard.');
      }
    } catch {
      setPasteNotice('Izin clipboard ditolak. Silakan tempel manual pada kolom input.');
    }
  }

  function runExample(sample: string, targetMode: QuickCheckMode = 'auto') {
    setMode(targetMode);
    setValue(sample);
    void executeSearch(sample, targetMode);
  }

  function handleVoiceClick() {
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      setListening(false);
      return;
    }

    const Ctor =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : undefined;

    if (!Ctor) {
      setSpeechSupported(false);
      setVoiceNote(
        'Browser ini belum mendukung input suara (Web Speech API). Silakan ketik atau tempel tautan, nama pinjol, nomor HP, rekening, atau chat di bawah.'
      );
      inputRef.current?.focus();
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'id-ID';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let finalTranscript = '';

      recognition.onstart = () => {
        setListening(true);
        setVoiceNote('Mendengarkan (Bahasa Indonesia)… Sebutkan nama aplikasi/pinjol, domain, nomor, atau isi pesan.');
      };

      recognition.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i]?.[0]?.transcript || '';
          combined += piece;
          if (event.results[i]?.isFinal) {
            finalTranscript = combined;
          }
        }
        const sanitized = sanitizeClientText(combined);
        if (sanitized) setValue(sanitized);
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceNote('Izin mikrofon ditolak. Anda tetap bisa mengetik atau menempel langsung di kotak cari.');
        } else if (event.error === 'no-speech') {
          setVoiceNote('Suara tidak terdengar. Coba tekan tombol suara lagi atau ketik langsung.');
        } else {
          setVoiceNote('Input suara sedang tidak tersedia. Gunakan kotak pencarian teks di bawah.');
        }
        inputRef.current?.focus();
      };

      recognition.onend = () => {
        setListening(false);
        const ready = sanitizeClientText(finalTranscript || inputRef.current?.value || '');
        if (ready) {
          setVoiceNote('Transkrip suara siap — memeriksa indikator lokal…');
          void executeSearch(ready, 'auto');
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setListening(false);
      setVoiceNote('Tidak dapat mengaktifkan mikrofon di browser ini. Silakan ketik atau tempel di kotak cari.');
      inputRef.current?.focus();
    }
  }

  const phoneState = normalizeIndonesianPhone(phoneInput);
  const accountDigits = normalizeAccountDigits(accountNumber);
  const activeSourcesCount = stats
    ? stats.by_source.filter((s) => s.count > 0 || s.status === 'SUCCESS').length
    : 0;

  return (
    <div className="universal-search-wrap">
      <form className="quick-check quick-check-beta" action="/check" onSubmit={handleSubmit}>
        <div className="quick-mode-tabs" role="tablist" aria-label="Mode cek cepat SELIDIKI">
          {MODE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              className={`quick-mode-tab${mode === tab.id ? ' is-active' : ''}`}
              onClick={() => {
                setMode(tab.id);
                setError('');
                setPasteNotice('');
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {mode === 'rekening' ? (
          <div className="stack quick-structured-pane">
            <BankPicker value={bankCode} onChange={setBankCode} idPrefix="home-bank" />
            <div className="quick-field-action-row">
              <label className="field quick-grow-field" htmlFor="home-account-number">
                Nomor Rekening / VA ({bankCode})
                <input
                  id="home-account-number"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={28}
                  required
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(normalizeAccountDigits(e.target.value))}
                  placeholder="Contoh: 1234567890 (spasi/strip dibersihkan otomatis)"
                />
              </label>
              <div className="quick-inline-btns">
                <button
                  type="button"
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => void handlePaste('rekening')}
                >
                  Tempel
                </button>
                <button className="landing-button" type="submit" disabled={busy}>
                  {busy ? 'Memeriksa…' : 'Cek Rekening'} <span aria-hidden>↗</span>
                </button>
              </div>
            </div>
            <p className={`format-hint${accountDigits.length >= 6 && accountDigits.length <= 20 ? ' is-valid' : ''}`}>
              {accountDigits.length === 0
                ? 'Hanya angka (6–20 digit). Nomor rekening di-hash dengan HMAC-SHA256 saat pemeriksaan.'
                : accountDigits.length >= 6 && accountDigits.length <= 20
                  ? `Format rekening siap dicek: ${bankCode} · ${accountDigits.length} digit`
                  : `Panjang saat ini ${accountDigits.length} digit (wajib 6–20 digit).`}
            </p>
          </div>
        ) : mode === 'phone' ? (
          <div className="stack quick-structured-pane">
            <div className="quick-field-action-row">
              <label className="field quick-grow-field" htmlFor="home-phone-number">
                Nomor HP / WhatsApp Indonesia
                <input
                  id="home-phone-number"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  maxLength={24}
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="Contoh: 0812-3456-7890 atau +62812…"
                />
              </label>
              <div className="quick-inline-btns">
                <button
                  type="button"
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => void handlePaste('phone')}
                >
                  Tempel
                </button>
                <button className="landing-button" type="submit" disabled={busy}>
                  {busy ? 'Memeriksa…' : 'Cek No. HP'} <span aria-hidden>↗</span>
                </button>
              </div>
            </div>
            <p className={`format-hint${phoneState.valid ? ' is-valid' : ''}`}>
              {phoneState.hint}
            </p>
          </div>
        ) : (
          <div className="quick-inputs quick-paste-row">
            <textarea
              ref={inputRef}
              data-quick-value
              value={value}
              onChange={(e) => setValue(e.target.value)}
              aria-label="Cari tautan/URL, nama pinjol atau investasi ilegal, nomor HP, rekening, atau tempel pesan chat"
              placeholder={
                mode === 'url'
                  ? 'Tempel link/domain (mis. dana-kaget-klaim.xyz) atau pesan chat WhatsApp — tanpa OTP/PIN'
                  : 'Tempel link/domain, ketik nama pinjol/investasi (mis. Smart Wallet, Dana Siap), nomor HP, rekening (BCA …), atau teks chat — tanpa OTP/PIN'
              }
              rows={2}
              maxLength={10000}
              required
              autoComplete="off"
            />
            <div className="quick-actions-col">
              <button className="landing-button" type="submit" disabled={busy}>
                {busy ? 'Memeriksa…' : 'Cek sekarang'} <span aria-hidden>↗</span>
              </button>
              <div className="quick-sub-actions">
                <button
                  type="button"
                  className="paste-compact"
                  disabled={busy}
                  onClick={() => void handlePaste(mode)}
                >
                  📋 Tempel
                </button>
                <button
                  type="button"
                  className={`mic-compact${listening ? ' is-listening' : ''}`}
                  onClick={handleVoiceClick}
                  aria-pressed={listening}
                  aria-label={listening ? 'Hentikan rekaman suara' : 'Gunakan input suara Bahasa Indonesia'}
                  title={
                    speechSupported
                      ? 'Input suara id-ID di browser (audio tidak dikirim ke server)'
                      : 'Browser belum mendukung Web Speech API'
                  }
                >
                  <span aria-hidden="true">{listening ? '■' : '🎙'}</span>{' '}
                  {listening ? 'Stop' : 'Suara'}
                </button>
              </div>
            </div>
          </div>
        )}

        {pasteNotice && (
          <p className="voice-status" role="status" aria-live="polite">
            {pasteNotice}
          </p>
        )}

        <div className="quick-examples" aria-label="Contoh pencarian cepat">
          <span className="examples-label">Coba cepat:</span>
          <button type="button" disabled={busy} onClick={() => runExample('Dana Siap')}>
            Pinjol Ilegal (OJK)
          </button>
          <button type="button" disabled={busy} onClick={() => runExample('Smart Wallet')}>
            Investasi Ilegal (OJK)
          </button>
          <button type="button" disabled={busy} onClick={() => runExample('dana-kaget-klaim.xyz', 'url')}>
            Domain CS Palsu
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runExample('Undangan nikah terlampir undangan.apk. Wajib DP dulu, tidak bisa COD.')}
          >
            Pesan .APK / DP
          </button>
        </div>

        <RecentChecks
          items={recentHistory}
          onClear={clearHistory}
          onSelectMode={(nextMode, nextBank) => {
            setMode(nextMode);
            if (nextBank) setBankCode(nextBank);
          }}
        />

        <div className="live-counter-strip" aria-live="polite">
          {liveStatsReady && stats ? (
            <>
              <span className="live-dot" aria-hidden="true" />
              <span>
                Mencakup <strong>{stats.total_indicators.toLocaleString('id-ID')}</strong> indikator ancaman aktif dari{' '}
                <strong>{activeSourcesCount}</strong> sumber publik &amp; regulator{' '}
                <span aria-hidden>·</span> {formatRelativeTime(stats.last_updated_at)}
              </span>
            </>
          ) : (
            <span>Basis data ancaman publik SELIDIKI siap memeriksa tautan, entitas OJK/BI, nomor, rekening, dan chat.</span>
          )}
        </div>

        {voiceNote && (
          <p className="voice-status" role="status" aria-live="polite">
            {voiceNote}
          </p>
        )}
      </form>

      {error && (
        <p className="note problem search-feedback" role="alert">
          {error}
        </p>
      )}

      {result && (
        <section
          className={`paper-card stack result search-result-card state ${stateClass(result.risk.label)}`}
          aria-live="polite"
          aria-label="Hasil pencarian universal SELIDIKI"
        >
          <div className="search-result-head">
            <div>
              <p className="eyebrow">
                Hasil Cek · {DETECTED_TYPE_LABELS[result.detectedType]}
              </p>
              <h2 className="mono search-result-title">{result.queryDisplay}</h2>
            </div>
            <button
              type="button"
              className="btn secondary"
              onClick={() => setResult(undefined)}
            >
              Tutup
            </button>
          </div>

          <RiskSummary risk={result.risk} />
          {result.urlShield && (result.urlShield.ssrfBlocked || result.urlShield.finalDomain || result.urlShield.domainAgeDays !== null || result.urlShield.realtimeFlags.length > 0) && (
            <aside className="note" aria-label="Sinyal verifikasi tautan real-time">
              <div className="inline">
                {result.urlShield.ssrfBlocked && (
                  <span className="pill">Diblokir SSRF Guard (Alamat Lokal/Privat)</span>
                )}
                {result.urlShield.isShortener && result.urlShield.finalDomain && (
                  <span className="pill">
                    Tautan pendek → <strong className="mono">{result.urlShield.finalDomain}</strong>
                  </span>
                )}
                {result.urlShield.domainAgeDays !== null && (
                  <span className="pill">
                    Umur domain: {result.urlShield.domainAgeDays.toLocaleString('id-ID')} hari
                    {result.urlShield.domainAgeDays <= 30 ? ' (baru — tingkatkan kewaspadaan)' : ''}
                  </span>
                )}
                {result.urlShield.realtimeFlags.map((flag) => (
                  <span key={flag} className="source-chip">
                    {flag === 'google_web_risk' ? 'Google Web Risk' : flag === 'urlscan_public' ? 'URLScan.io Public' : flag}
                  </span>
                ))}
              </div>
              {result.urlShield.advisoryNotice && (
                <p className="muted text-sm">{result.urlShield.advisoryNotice}</p>
              )}
              {result.urlShield.registeredAt && result.urlShield.domainAgeDays !== null && (
                <p className="muted text-sm">
                  Data registrasi domain ({result.urlShield.rdapSource || 'RDAP publik'}): {result.urlShield.registeredAt.slice(0, 10)}.
                </p>
              )}
            </aside>
          )}
          {(result.entity?.source === 'social_public_x' ||
            result.sourceAttribution.some((src) => src.source === 'social_public_x')) && (
            <aside className="note warning" aria-label="Keterangan sumber laporan media sosial">
              <p>
                <span className="pill">Laporan Publik Media Sosial</span>{' '}
                <strong>Pernah disebut di beberapa laporan publik media sosial — belum terverifikasi resmi.</strong>
              </p>
              <p className="text-sm muted">
                Sinyal ini berasal dari ekstraksi otomatis dengan ambang minimal 3 akun publik berbeda dan bukan putusan hukum.{' '}
                <Link href="/sanggah" className="text-link">
                  Ajukan Sanggahan / Koreksi ↗
                </Link>
              </p>
            </aside>
          )}
          <LookupExtras result={result} />
          <SocialEngineeringCard
            tactics={result.tactics}
            nextSteps={result.nextSteps}
            officialEscalationLinks={result.officialEscalationLinks}
            showDisputeLink
          />

          {result.matches.length > 0 && (
            <div className="stack divider">
              <h3>Kecocokan Indikator &amp; Sumber Data ({result.matches.length})</h3>
              <ul className="match-list">
                {result.matches.map((m) => (
                  <li key={m.id} className="match-item">
                    <div className="inline">
                      <strong className="mono">{m.display}</strong>
                      <span className="pill">{m.categoryLabel}</span>
                      <span className="source-chip">{m.sourceLabel}</span>
                    </div>
                    <p className="muted text-sm">
                      Klasifikasi sumber: {m.sourceTypeLabel}
                      {m.externalRef ? ` · Referensi: ${m.externalRef}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.signals.length > 0 && (
            <div className="stack divider">
              <h3>Pola Risiko Terdeteksi ({result.signals.length})</h3>
              <ul className="signal-list">
                {result.signals.map((sig) => (
                  <li key={sig.code}>
                    <strong>
                      {SIGNAL_LABELS[sig.code] || sig.code} · +{sig.weight}
                    </strong>
                    <p>{sig.explanation}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {(result.sourceAttribution.length > 0 || result.dataFreshness) && (
            <div className="stack divider">
              {result.sourceAttribution.length > 0 && (
                <div className="inline">
                  <span className="eyebrow">Sumber data:</span>
                  {result.sourceAttribution.map((src) => (
                    <span key={src.source} className="source-chip">
                      {src.label}
                    </span>
                  ))}
                </div>
              )}
              {result.dataFreshness && (
                <p className="muted text-sm">Pembaruan data: {result.dataFreshness}</p>
              )}
            </div>
          )}

          <RiskNotice />

          <div className="form-actions">
            <Link className="btn" href="/check">Buka Pemeriksaan Lanjutan ↗</Link>
            <Link className="btn secondary" href="/lapor">Laporkan Dugaan Penipuan</Link>
            <Link className="btn secondary" href="/sanggah">Ajukan Sanggahan</Link>
          </div>
        </section>
      )}
    </div>
  );
}
