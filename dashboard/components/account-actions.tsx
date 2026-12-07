'use client';

import { useState } from 'react';

export function AccountLogoutButton({
  label = 'Keluar dari Akun',
  redirectTo = '/login',
  className = 'btn secondary',
}: {
  label?: string;
  redirectTo?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);

  async function handleLogout() {
    setBusy(true);
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' });
      await fetch('/api/admin/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      window.dispatchEvent(new Event('selidiki-auth-changed'));
      window.location.href = redirectTo;
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className={className} disabled={busy} onClick={() => void handleLogout()}>
      {busy ? 'Keluar…' : label}
    </button>
  );
}
