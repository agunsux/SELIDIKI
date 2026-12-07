'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type AuthUser = {
  id: number;
  email: string;
  full_name: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
};

export function AuthNav() {
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  async function refreshUser(signal?: AbortSignal) {
    try {
      const res = await fetch('/api/v1/auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      });
      if (!res.ok) {
        if (!signal?.aborted) setUser(null);
        return;
      }
      const data = (await res.json()) as { authenticated?: boolean; user?: AuthUser };
      if (!signal?.aborted) {
        setUser(data?.authenticated && data.user ? data.user : null);
      }
    } catch {
      if (!signal?.aborted) setUser(null);
    } finally {
      if (!signal?.aborted) setLoaded(true);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refreshUser(controller.signal);
    const onAuthChanged = () => void refreshUser();
    window.addEventListener('selidiki-auth-changed', onAuthChanged);
    return () => {
      controller.abort();
      window.removeEventListener('selidiki-auth-changed', onAuthChanged);
    };
  }, [pathname]);

  async function handleLogout() {
    setBusy(true);
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' });
      await fetch('/api/admin/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
      setUser(null);
      window.dispatchEvent(new Event('selidiki-auth-changed'));
      if (pathname.startsWith('/admin') || pathname.startsWith('/account')) {
        window.location.href = '/login';
      }
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) {
    return (
      <span className="auth-nav" aria-label="Menu akun">
        <Link href="/login">Masuk</Link>
        <Link href="/signup" className="auth-nav-cta">Daftar</Link>
      </span>
    );
  }

  if (!user) {
    return (
      <span className="auth-nav" aria-label="Menu akun">
        <Link href="/login">Masuk</Link>
        <Link href="/signup" className="auth-nav-cta">Daftar</Link>
      </span>
    );
  }

  return (
    <span className="auth-nav" aria-label="Status akun aktif">
      <Link href="/account" className="auth-user-pill" title={user.email}>
        {user.full_name || user.email}
      </Link>
      {user.role === 'admin' && (
        <Link href="/admin" className="auth-admin-pill">
          Admin Panel
        </Link>
      )}
      <button type="button" className="auth-logout-btn" disabled={busy} onClick={() => void handleLogout()}>
        {busy ? 'Keluar…' : 'Keluar'}
      </button>
    </span>
  );
}
