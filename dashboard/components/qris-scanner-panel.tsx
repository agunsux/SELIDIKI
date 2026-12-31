'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import jsQR from 'jsqr';
import Link from 'next/link';
import {
  formatQrisAmount,
  inspectQrPayload,
  type QrInspectionResult,
} from '@/lib/qris-parser';
import { api, errorText } from '@/lib/client';
import type { UniversalSearchResult } from '@/lib/contracts';
import { RiskNotice, RiskSummary, stateClass } from './risk';
import { SocialEngineeringCard } from './social-engineering-card';

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

async function decodeImageFileClientSide(file: File): Promise<string | null> {
  if (typeof window === 'undefined') return null;

  const bitmap = await createImageBitmap(file);
  try {
    // 1. Prefer native BarcodeDetector when available
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (Detector) {
      try {
        const detector = new Detector({ formats: ['qr_code'] });
        const found = await detector.detect(bitmap);
        if (found?.[0]?.rawValue) return found[0].rawValue;
      } catch {
        // Fallback to pure JS decoder
      }
    }

    // 2. Fallback to jsQR on an offscreen canvas (100% local in browser)
    const maxDim = 1024;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
      inversionAttempts: 'attemptBoth',
    });
    return decoded?.data || null;
  } finally {
    bitmap.close();
  }
}

export function QrisScannerPanel() {
  const [rawInput, setRawInput] = useState('');
  const [inspection, setInspection] = useState<QrInspectionResult | null>(null);
  const [selidikiResult, setSelidikiResult] = useState<UniversalSearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [decodeStatus, setDecodeStatus] = useState('');
  const [error, setError] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  function stopCamera() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }

  useEffect(() => () => stopCamera(), []);

  async function runSelidikiCheck(query: string) {
    const clean = query.trim();
    if (!clean) return;
    setBusy(true);
    setError('');
    setSelidikiResult(null);
    try {
      const res = await api<UniversalSearchResult>('search/universal', 'POST', { query: clean });
      setSelidikiResult(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function processDecodedPayload(payload: string) {
    const trimmed = payload.trim();
    if (!trimmed) return;
    setRawInput(trimmed);
    const parsed = inspectQrPayload(trimmed);
    setInspection(parsed);
    setSelidikiResult(null);
    setError('');
    if (parsed.kind === 'url') {
      setDecodeStatus('QR berisi tautan/URL. Memeriksa keamanan tautan lewat URL Shield SELIDIKI…');
      void runSelidikiCheck(parsed.url);
    } else if (parsed.kind === 'qris') {
      setDecodeStatus('Payload QRIS berhasil dibaca 100% lokal di browser (gambar tidak dikirim ke server).');
    } else {
      setDecodeStatus('Isi QR terbaca sebagai teks. Anda dapat memeriksanya di database SELIDIKI.');
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    setDecodeStatus('Membaca kode QR secara lokal di browser…');
    try {
      if (file.size > 10 * 1024 * 1024) {
        setError('Ukuran gambar terlalu besar (maksimal 10 MB).');
        setDecodeStatus('');
        return;
      }
      const value = await decodeImageFileClientSide(file);
      if (!value) {
        setError('Kode QR tidak terdeteksi pada gambar tersebut. Coba gambar yang lebih terang, jelas, dan tidak terpotong.');
        setDecodeStatus('');
        return;
      }
      processDecodedPayload(value);
    } catch {
      setError('Gagal membaca file gambar di browser. Pastikan format JPG, PNG, atau WebP.');
      setDecodeStatus('');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function startCamera() {
    if (cameraActive) {
      stopCamera();
      return;
    }
    setError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Kamera tidak tersedia pada browser ini. Unggah gambar QR dari galeri atau tempel payload QRIS.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setDecodeStatus('Arahkan kamera ke kode QR / QRIS… (pemindaian 100% di perangkat Anda).');

      await new Promise((r) => setTimeout(r, 80));
      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }
      video.srcObject = stream;
      await video.play();

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });

      const scanFrame = () => {
        if (!streamRef.current || !videoRef.current) return;
        if (video.readyState >= 2 && ctx && video.videoWidth > 0) {
          canvas.width = Math.min(640, video.videoWidth);
          canvas.height = Math.round((canvas.width / video.videoWidth) * video.videoHeight);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
          if (found?.data) {
            stopCamera();
            processDecodedPayload(found.data);
            return;
          }
        }
        rafRef.current = requestAnimationFrame(scanFrame);
      };
      rafRef.current = requestAnimationFrame(scanFrame);
    } catch {
      stopCamera();
      setError('Izin kamera ditolak atau kamera sedang dipakai aplikasi lain. Unggah foto QR sebagai alternatif.');
    }
  }

  return (
    <div className="stack">
      <div className="stack">
        <h2>Pindai QR Code &amp; Inspektor QRIS (100% Lokal · Rp 0)</h2>
        <p className="muted">
          Gambar QR/QRIS diproses sepenuhnya di browser Anda — <strong>tidak pernah dikirim ke server</strong> maupun layanan AI pihak ketiga.
        </p>

        <div className="form-actions">
          <button
            type="button"
            className="btn accent"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            Pilih / Unggah Gambar QR
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => void startCamera()}
            disabled={busy}
          >
            {cameraActive ? 'Tutup Kamera' : 'Pindai via Kamera'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => void handleFileChange(e)}
          />
        </div>

        {cameraActive && (
          <div className="note" style={{ padding: '0.5rem' }}>
            <video
              ref={videoRef}
              playsInline
              muted
              style={{ width: '100%', maxHeight: '320px', borderRadius: '0.5rem', objectFit: 'cover' }}
            />
          </div>
        )}

        <label className="field">
          Atau tempel payload teks QRIS / tautan QR secara manual
          <textarea
            rows={3}
            maxLength={4000}
            value={rawInput}
            onChange={(e) => setRawInput(e.target.value)}
            placeholder="Contoh: 00020101021126... atau https://..."
          />
        </label>
        <div className="form-actions">
          <button
            type="button"
            className="btn secondary"
            disabled={busy || !rawInput.trim()}
            onClick={() => processDecodedPayload(rawInput)}
          >
            Inspeksi Payload QR / QRIS
          </button>
        </div>

        {decodeStatus && (
          <p className="note" role="status" aria-live="polite">
            {decodeStatus}
          </p>
        )}
        {error && (
          <p className="note problem" role="alert">
            {error}
          </p>
        )}
      </div>

      {inspection?.kind === 'qris' && (
        <section className="paper-card stack" aria-label="Rincian payload QRIS">
          <div className="inline" style={{ justifyContent: 'space-between' }}>
            <div>
              <p className="eyebrow">Inspektor EMVCo QRIS</p>
              <h3>{inspection.qris.merchantName || 'Nama merchant tidak terbaca'}</h3>
            </div>
            <span className={`pill${inspection.qris.crcValid ? '' : ' warning'}`}>
              {inspection.qris.crcValid ? 'CRC-16 Valid' : 'CRC-16 Tidak Valid'}
            </span>
          </div>

          <dl className="pair" style={{ margin: 0 }}>
            <div>
              <dt className="muted text-sm">Kota Merchant</dt>
              <dd style={{ margin: 0 }}><strong>{inspection.qris.merchantCity || 'Tidak tercantum'}</strong></dd>
            </div>
            <div>
              <dt className="muted text-sm">NMID</dt>
              <dd style={{ margin: 0 }} className="mono">{inspection.qris.nmid || 'Tidak tercantum'}</dd>
            </div>
            <div>
              <dt className="muted text-sm">Jenis QRIS</dt>
              <dd style={{ margin: 0 }}>
                <strong>
                  {inspection.qris.qrisType === 'STATIS'
                    ? 'Statis (Tag 01 = 11)'
                    : inspection.qris.qrisType === 'DINAMIS'
                      ? 'Dinamis (Tag 01 = 12)'
                      : 'Tidak diketahui'}
                </strong>
              </dd>
            </div>
            <div>
              <dt className="muted text-sm">Nominal / Mata Uang</dt>
              <dd style={{ margin: 0 }}>
                <strong>
                  {formatQrisAmount(inspection.qris.amount) || 'Ditentukan pembeli'} · {inspection.qris.currencyLabel || 'N/A'}
                </strong>
              </dd>
            </div>
          </dl>

          {inspection.qris.warnings.length > 0 && (
            <div className="note warning stack">
              <strong>Peringatan Validasi QRIS</strong>
              <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
                {inspection.qris.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <p className="note">
            <strong>Pastikan Nama Merchant di atas cocok dengan toko tujuan sebelum membayar.</strong> Validitas CRC-16 hanya memastikan kode tidak rusak/diubah — tetap waspada terhadap stiker QR palsu yang ditempel di atas QR asli.
          </p>

          <div className="form-actions">
            {inspection.qris.merchantName && (
              <button
                type="button"
                className="btn accent"
                disabled={busy}
                onClick={() => void runSelidikiCheck(inspection.qris.merchantName || '')}
              >
                {busy ? 'Memeriksa…' : 'Cek Nama Merchant di SELIDIKI'}
              </button>
            )}
            <Link className="btn secondary" href="/lapor">
              Laporkan QR Mencurigakan
            </Link>
          </div>
        </section>
      )}

      {inspection?.kind === 'text' && !selidikiResult && (
        <section className="paper-card stack">
          <p className="eyebrow">Teks Hasil Dekode QR</p>
          <p className="mono" style={{ wordBreak: 'break-word' }}>{inspection.raw}</p>
          <button
            type="button"
            className="btn accent"
            disabled={busy}
            onClick={() => void runSelidikiCheck(inspection.raw)}
          >
            {busy ? 'Memeriksa…' : 'Periksa Isi QR di SELIDIKI'}
          </button>
        </section>
      )}

      {selidikiResult && (
        <section className={`paper-card stack result state ${stateClass(selidikiResult.risk.label)}`} aria-live="polite">
          <div>
            <p className="eyebrow">Hasil Pemeriksaan QR di SELIDIKI</p>
            <h3 className="mono">{selidikiResult.queryDisplay}</h3>
          </div>
          <RiskSummary risk={selidikiResult.risk} />
          <SocialEngineeringCard
            tactics={selidikiResult.tactics}
            nextSteps={selidikiResult.nextSteps}
            officialEscalationLinks={selidikiResult.officialEscalationLinks}
            showDisputeLink
          />
          <RiskNotice />
        </section>
      )}
    </div>
  );
}
