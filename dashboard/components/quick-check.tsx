'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { banks } from '@/lib/contracts';
import { stageQuickCheck, type QuickCheckDraft } from '@/lib/quick-check';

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

const KNOWN_BANK_CODES = new Set<string>(banks.map(([code]) => code));
const BANK_ALIASES: Record<string, string> = {
  'CIMB NIAGA': 'CIMB',
  'BANK JAGO': 'JAGO',
  'GO-PAY': 'GOPAY',
  SPAY: 'SHOPEEPAY',
};

const DIRECT_BANK_REGEX =
  /^(?:cek\s+)?(?:bank\s+)?(BCA|BRI|BNI|MANDIRI|BSI|CIMB(?:\s+NIAGA)?|PERMATA|SEABANK|BANK\s+JAGO|JAGO|DANA|OVO|GOPAY|GO-PAY|SHOPEEPAY|SPAY|LINKAJA)[\s:\-]+([0-9][0-9\s\-\.\(\)]{4,24}[0-9])$/i;
const DIRECT_PHONE_REGEX = /^(?:cek\s+)?((?:\+62|62|0)8[0-9\s\-\.\(\)]{6,16}[0-9])$/i;

function sanitizeClientTranscript(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 10000);
}

function classifyQuickInput(raw: string): QuickCheckDraft {
  const clean = sanitizeClientTranscript(raw);
  if (!clean.includes('\n') && clean.length <= 64) {
    const bankMatch = clean.match(DIRECT_BANK_REGEX);
    if (bankMatch) {
      const rawBank = bankMatch[1].toUpperCase().replace(/\s+/g, ' ');
      const bankCode = BANK_ALIASES[rawBank] || rawBank;
      const digits = bankMatch[2].replace(/\D/g, '');
      if (KNOWN_BANK_CODES.has(bankCode) && digits.length >= 6 && digits.length <= 20) {
        return { entity: { type: 'BANK_ACCOUNT', bankCode, value: digits }, autoCheck: true };
      }
    }

    const phoneMatch = clean.match(DIRECT_PHONE_REGEX);
    if (phoneMatch) {
      const digits = phoneMatch[1].replace(/\D/g, '');
      if (digits.length >= 9 && digits.length <= 15) {
        return { entity: { type: 'PHONE', value: phoneMatch[1].trim() }, autoCheck: true };
      }
    }
  }
  return { text: clean, autoScan: true };
}

export function QuickCheck() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [speechSupported, setSpeechSupported] = useState(true);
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

  function runQuickCheck(rawText: string) {
    const clean = sanitizeClientTranscript(rawText);
    if (!clean) return;
    stageQuickCheck(classifyQuickInput(clean));
    router.push('/check');
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    runQuickCheck(value);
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
        'Browser ini belum mendukung input suara (Web Speech API). Silakan ketik atau tempel chat, nomor HP, rekening, atau tautan di kotak bawah.'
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
        setVoiceNote('Mendengarkan (Bahasa Indonesia)… Bacakan nomor, rekening, atau isi pesan mencurigakan.');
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
        const sanitized = sanitizeClientTranscript(combined);
        if (sanitized) setValue(sanitized);
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceNote('Izin mikrofon ditolak. Anda tetap bisa mengetik atau menempel teks langsung di bawah.');
        } else if (event.error === 'no-speech') {
          setVoiceNote('Suara tidak terdengar. Coba tekan mikrofon lagi atau tempel teks langsung.');
        } else {
          setVoiceNote('Input suara tidak tersedia saat ini. Gunakan kotak tempel teks di bawah.');
        }
        inputRef.current?.focus();
      };

      recognition.onend = () => {
        setListening(false);
        const ready = sanitizeClientTranscript(finalTranscript || inputRef.current?.value || '');
        if (ready) {
          setVoiceNote('Transkrip suara siap — memulai pengecekan lokal…');
          runQuickCheck(ready);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setListening(false);
      setVoiceNote('Tidak dapat mengaktifkan mikrofon di browser ini. Silakan ketik atau tempel teks di bawah.');
      inputRef.current?.focus();
    }
  }

  return (
    <form className="quick-check quick-check-beta" action="/check" onSubmit={handleSubmit}>
      <div className="voice-bar">
        <button
          type="button"
          className={`mic-button${listening ? ' is-listening' : ''}`}
          onClick={handleVoiceClick}
          aria-pressed={listening}
          aria-label={listening ? 'Hentikan rekaman suara' : 'Bicara untuk cek risiko dalam Bahasa Indonesia'}
        >
          <span className="mic-dot" aria-hidden="true">{listening ? '■' : '🎙'}</span>
          <span>
            <strong>{listening ? 'Mendengarkan… Ketuk untuk berhenti' : 'Bicara Sekarang (Suara id-ID)'}</strong>
            <small>
              {speechSupported
                ? 'Diproses di browser Anda · audio mentah tidak dikirim ke server'
                : 'Mode teks aktif · tempel chat, nomor, rekening, atau tautan'}
            </small>
          </span>
        </button>
      </div>

      <div className="quick-inputs quick-paste-row">
        <textarea
          ref={inputRef}
          data-quick-value
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label="Tempel chat, nomor HP, rekening bank, atau tautan"
          placeholder="Tempel chat mencurigakan, tautan, nomor HP (0812…), atau Bank + rekening (BCA 1234567890) — tanpa OTP/PIN"
          rows={2}
          maxLength={10000}
          required
          autoComplete="off"
        />
        <button className="landing-button" type="submit">
          Cek sekarang <span aria-hidden>↗</span>
        </button>
      </div>

      <div className="quick-examples" aria-label="Contoh isian cepat">
        <button type="button" onClick={() => setValue('081234567890')}>Contoh Nomor</button>
        <button type="button" onClick={() => setValue('BCA 1234567890')}>Contoh Rekening</button>
        <button
          type="button"
          onClick={() =>
            setValue('Undangan nikah terlampir undangan.apk. Wajib DP dulu, tidak bisa COD.')
          }
        >
          Contoh Chat APK
        </button>
      </div>

      {voiceNote && (
        <p className="voice-status" role="status" aria-live="polite">
          {voiceNote}
        </p>
      )}
    </form>
  );
}
