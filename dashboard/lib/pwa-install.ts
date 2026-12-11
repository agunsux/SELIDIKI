export const PWA_DISMISS_KEY = 'selidiki_pwa_dismissed_at';
export const PWA_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

export function isPwaDismissed(value: string | null, now = Date.now()) {
  if (!value || !/^\d+$/.test(value)) return false;
  const timestamp = Number(value);
  return timestamp > 0 && now >= timestamp && now - timestamp < PWA_COOLDOWN_MS;
}

export function isIosSafari(userAgent: string, platform: string, touchPoints: number) {
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || (platform === 'MacIntel' && touchPoints > 1);
  return ios && /Version\/.*Safari\//i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
}