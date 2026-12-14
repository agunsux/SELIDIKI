'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  isIosSafari,
  isPwaDismissed,
  isStandaloneDisplay,
  PWA_DISMISS_KEY,
} from '@/lib/pwa-install';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Shared client state so PwaInstallTrigger on `/` and `/check` and PwaInstallBanner stay synchronized.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

function subscribeInstallState(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let swAndEventsBound = false;

function ensurePwaListenersBound() {
  if (typeof window === 'undefined' || swAndEventsBound) return;
  swAndEventsBound = true;

  if (process.env.NODE_ENV === 'production' && window.isSecureContext && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyListeners();
  });
}

function usePwaInstallStatus() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [standalone, setStandalone] = useState(false);

  useEffect(() => {
    ensurePwaListenersBound();
    setInstallEvent(deferredPrompt);
    setIos(isIosSafari(navigator.userAgent, navigator.platform, navigator.maxTouchPoints));

    const display = window.matchMedia('(display-mode: standalone)');
    const updateDisplay = () =>
      setStandalone(
        isStandaloneDisplay(display.matches, (navigator as Navigator & { standalone?: boolean }).standalone)
      );

    updateDisplay();
    display.addEventListener('change', updateDisplay);
    const unsub = subscribeInstallState(() => {
      setInstallEvent(deferredPrompt);
      updateDisplay();
    });

    return () => {
      display.removeEventListener('change', updateDisplay);
      unsub();
    };
  }, []);

  async function triggerInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!deferredPrompt) return 'unavailable';
    const current = deferredPrompt;
    deferredPrompt = null;
    notifyListeners();
    try {
      const choice = await current.prompt();
      if (choice.outcome === 'accepted') setStandalone(true);
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }

  return { installEvent, ios, standalone, triggerInstall };
}

export function PwaInstallTrigger({ compact = false }: { compact?: boolean }) {
  const { installEvent, ios, standalone, triggerInstall } = usePwaInstallStatus();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (standalone || (!installEvent && !ios)) return null;

  return (
    <div className="pwa-trigger-wrap">
      {installEvent ? (
        <button
          type="button"
          className={compact ? 'btn secondary pwa-trigger-btn' : 'btn accent pwa-trigger-btn'}
          onClick={() => void triggerInstall()}
        >
          <span aria-hidden="true">📲</span> Pasang SELIDIKI di Layar Utama
        </button>
      ) : (
        <button
          type="button"
          className="btn secondary pwa-trigger-btn"
          aria-expanded={showIosGuide}
          onClick={() => setShowIosGuide((v) => !v)}
        >
          <span aria-hidden="true">📲</span> Pasang di Layar Utama (iPhone/iPad)
        </button>
      )}
      {ios && showIosGuide && (
        <div className="pwa-ios-steps" role="note" aria-label="Panduan pemasangan di Safari iOS">
          <ol>
            <li>
              Ketuk ikon <strong>Bagikan (Share)</strong> <span className="pwa-ios-icon" aria-hidden="true">⬆️</span> di bilah bawah Safari.
            </li>
            <li>
              Gulir dan pilih <strong>&ldquo;Tambah ke Layar Utama&rdquo;</strong>{' '}
              <span className="pwa-ios-icon" aria-hidden="true">＋</span> lalu ketuk <strong>Tambah</strong>.
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}

export function PwaInstallBanner() {
  const path = usePathname();
  const { installEvent, ios, standalone, triggerInstall } = usePwaInstallStatus();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(isPwaDismissed(localStorage.getItem(PWA_DISMISS_KEY)));
    } catch {
      setDismissed(false);
    }
  }, []);

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(PWA_DISMISS_KEY, String(Date.now()));
    } catch {
      // Storage may be blocked in private browsing.
    }
  }

  async function install() {
    const outcome = await triggerInstall();
    if (outcome === 'dismissed') dismiss();
  }

  // Render unobtrusively at the bottom of public entry pages (`/` and `/check`), never as a blocking modal.
  if ((path !== '/' && path !== '/check') || standalone || dismissed || (!installEvent && !ios)) {
    return null;
  }

  return (
    <aside className="shell pwa-banner-shell" aria-label="Pasang aplikasi SELIDIKI di Layar Utama">
      <div className="paper-card pwa-install-card">
        <div className="pwa-install-copy">
          <p className="eyebrow">Akses 1-Ketuk · Aplikasi Web SELIDIKI</p>
          <strong>Pasang SELIDIKI di Layar Utama</strong>
          {installEvent ? (
            <p className="muted text-sm">
              Buka cek cepat Nomor Rekening, Nomor HP, dan terima Share langsung dari WhatsApp tanpa unduh berat.
            </p>
          ) : (
            <ol className="pwa-ios-inline-steps">
              <li>
                Ketuk tombol <strong>Bagikan (Share)</strong> <span className="pwa-ios-icon" aria-hidden="true">⬆️</span> di Safari.
              </li>
              <li>
                Pilih <strong>&ldquo;Tambah ke Layar Utama&rdquo;</strong> <span className="pwa-ios-icon" aria-hidden="true">＋</span>.
              </li>
            </ol>
          )}
        </div>
        <div className="form-actions">
          {installEvent && (
            <button type="button" className="btn accent" onClick={() => void install()}>
              Pasang Sekarang
            </button>
          )}
          <button type="button" className="btn secondary" onClick={dismiss}>
            Nanti (7 hari)
          </button>
        </div>
      </div>
    </aside>
  );
}
