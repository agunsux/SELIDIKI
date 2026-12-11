'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { isIosSafari, isPwaDismissed, PWA_DISMISS_KEY } from '@/lib/pwa-install';

interface InstallEvent extends Event {
  prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstallPrompt() {
  const path = usePathname();
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [standalone, setStandalone] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (window.isSecureContext && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
    }
    try { setDismissed(isPwaDismissed(localStorage.getItem(PWA_DISMISS_KEY))); }
    catch { setDismissed(false); }
    setIos(isIosSafari(navigator.userAgent, navigator.platform, navigator.maxTouchPoints));
    const display = window.matchMedia('(display-mode: standalone)');
    const updateDisplay = () => setStandalone(display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);
    const capture = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallEvent);
    };
    const installed = () => { setStandalone(true); setInstallEvent(null); };
    updateDisplay();
    display.addEventListener('change', updateDisplay);
    window.addEventListener('beforeinstallprompt', capture);
    window.addEventListener('appinstalled', installed);
    return () => {
      display.removeEventListener('change', updateDisplay);
      window.removeEventListener('beforeinstallprompt', capture);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  function dismiss() {
    setDismissed(true);
    try { localStorage.setItem(PWA_DISMISS_KEY, String(Date.now())); } catch { /* Storage may be blocked. */ }
  }

  async function install() {
    if (!installEvent) return;
    setInstallEvent(null);
    try {
      if ((await installEvent.prompt()).outcome === 'dismissed') dismiss();
      else setStandalone(true);
    } catch { /* A browser can invalidate a deferred prompt. */ }
  }

  // Use the bottom of the public home page only; never overlay a form or use a modal.
  if (path !== '/' || standalone || dismissed || (!installEvent && !ios)) return null;
  return <aside className="shell" aria-label="Pemasangan aplikasi Selidiki">
    <div className="paper-card form-actions">
      {installEvent
        ? <button type="button" className="btn accent" onClick={() => void install()}>Pasang Aplikasi Selidiki</button>
        : <span>Pasang Selidiki: ketuk Bagikan → Tambah ke Layar Utama</span>}
      <button type="button" className="btn secondary" onClick={dismiss}>Tutup</button>
    </div>
  </aside>;
}