'use client';
import { LookupExtras } from './support-tip-banner';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, errorText } from '@/lib/client';
import type { PublicStats, UniversalSearchResult } from '@/lib/contracts';
import { RiskNotice, RiskSummary, stateClass } from './risk';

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
};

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
  const [value, setValue] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [speechSupported, setSpeechSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<UniversalSearchResult>();
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const supported =
      typeof window !== 'undefined' &&
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    setSpeechSupported(supported);
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, []);

  async function executeSearch(rawQuery: string) {
    const clean = sanitizeClientText(rawQuery);
    if (!clean) return;
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const res = await api<UniversalSearchResult>('search/universal', 'POST', { query: clean });
      setResult(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executeSearch(value);
  }

  function runExample(sample: string) {
    setValue(sample);
    void executeSearch(sample);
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
          void executeSearch(ready);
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

  const activeSourcesCount = stats
    ? stats.by_source.filter((s) => s.count > 0 || s.status === 'SUCCESS').length
    : 0;

  return (
    <div className="universal-search-wrap">
      <form className="quick-check quick-check-beta" action="/check" onSubmit={handleSubmit}>
        <div className="quick-inputs quick-paste-row">
          <textarea
            ref={inputRef}
            data-quick-value
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-label="Cari tautan/URL, nama pinjol atau investasi ilegal, nomor HP, rekening, atau tempel pesan chat"
            placeholder="Tempel link/domain, ketik nama pinjol/investasi (mis. Smart Wallet, Dana Siap), nomor HP, rekening (BCA …), atau teks chat — tanpa OTP/PIN"
            rows={2}
            maxLength={10000}
            required
            autoComplete="off"
          />
          <div className="quick-actions-col">
            <button className="landing-button" type="submit" disabled={busy}>
              {busy ? 'Memeriksa…' : 'Cek sekarang'} <span aria-hidden>↗</span>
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
              {listening ? 'Stop' : 'Suara id-ID'}
            </button>
          </div>
        </div>

        <div className="quick-examples" aria-label="Contoh pencarian cepat">
          <span className="examples-label">Coba cepat:</span>
          <button type="button" disabled={busy} onClick={() => runExample('Dana Siap')}>
            Pinjol Ilegal (OJK)
          </button>
          <button type="button" disabled={busy} onClick={() => runExample('Smart Wallet')}>
            Investasi Ilegal (OJK)
          </button>
          <button type="button" disabled={busy} onClick={() => runExample('http://bit.ly/klaim-hadiah-blokir')}>
            Tautan Phishing
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => runExample('Undangan nikah terlampir undangan.apk. Wajib DP dulu, tidak bisa COD.')}
          >
            Pesan .APK / DP
          </button>
        </div>

        <div className="live-counter-strip" aria-live="polite">
          {liveStatsReady && stats ? (
            <>
              <span className="live-dot" aria-hidden="true" />
              <span>
                Mencakup <strong>{stats.total_indicators.toLocaleString('id-ID')}</strong> indikator ancaman aktif dari{' '}
                <strong>{activeSourcesCount}</strong> sumber publik &amp; OJK{' '}
                <span aria-hidden>·</span> {formatRelativeTime(stats.last_updated_at)}
              </span>
            </>
          ) : (
            <span>Basis data ancaman publik SELIDIKI siap memeriksa tautan, entitas OJK, nomor, rekening, dan chat.</span>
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
          <LookupExtras result={result} />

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

          {result.sourceAttribution.length > 0 && (
            <div className="inline divider">
              <span className="eyebrow">Sumber Pemeriksaan:</span>
              {result.sourceAttribution.map((src) => (
                <span key={src.source} className="source-chip">
                  {src.label}
                </span>
              ))}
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
