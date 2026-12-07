'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';

type AuthResponse = {
  authenticated?: boolean;
  role?: 'user' | 'admin';
  user?: {
    email: string;
    full_name: string;
    role: 'user' | 'admin';
  };
  message?: string;
  error?: string;
};

function sanitizeNextPath(raw: string | undefined, fallback: string) {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return fallback;
  }
  return raw;
}

export function AuthForm({ mode, nextPath }: { mode: 'login' | 'signup'; nextPath?: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');

    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get('email') || '').trim().toLowerCase();
    const password = String(fields.get('password') || '');

    if (mode === 'signup') {
      const fullName = String(fields.get('full_name') || '').trim();
      const confirm = String(fields.get('confirm_password') || '');
      if (fullName.length < 2) {
        setError('Nama lengkap minimal 2 karakter.');
        return;
      }
      if (password.length < 8) {
        setError('Kata sandi minimal 8 karakter.');
        return;
      }
      if (password !== confirm) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }

      setBusy(true);
      try {
        const res = await fetch('/api/v1/auth/signup', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ full_name: fullName, email, password }),
        });
        const data = (await res.json().catch(() => ({}))) as AuthResponse;
        if (!res.ok) {
          setError(data.message || data.error || 'Pendaftaran gagal. Periksa kembali data Anda.');
          setBusy(false);
          return;
        }
        const checkMe = await fetch('/api/v1/auth/me', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        if (!checkMe.ok) {
          setError('Akun dibuat, namun sesi cookie gagal disimpan di browser. Pastikan cookie diizinkan lalu masuk ulang.');
          setBusy(false);
          return;
        }
        window.dispatchEvent(new Event('selidiki-auth-changed'));
        window.location.assign(sanitizeNextPath(nextPath, '/account'));
      } catch {
        setError('Koneksi terputus. Coba lagi.');
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as AuthResponse;
      if (!res.ok) {
        if (res.status === 401) {
          setError(data.message || 'Email atau kata sandi salah.');
        } else if (res.status === 403) {
          setError(data.message || 'Akun Anda sedang dinonaktifkan.');
        } else if (res.status === 429) {
          setError(data.message || 'Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.');
        } else {
          setError(data.message || data.error || 'Gagal masuk. Periksa kembali data Anda.');
        }
        setBusy(false);
        return;
      }
      const checkMe = await fetch('/api/v1/auth/me', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      if (!checkMe.ok) {
        setError('Login berhasil tetapi sesi cookie gagal disimpan di browser. Pastikan cookie diizinkan lalu coba lagi.');
        setBusy(false);
        return;
      }
      window.dispatchEvent(new Event('selidiki-auth-changed'));
      const defaultDest = data.role === 'admin' ? '/admin' : '/account';
      window.location.assign(sanitizeNextPath(nextPath, defaultDest));
    } catch {
      setError('Koneksi terputus. Coba lagi.');
      setBusy(false);
    }
  }

  return (
    <form className="paper-card auth-card stack" onSubmit={handleSubmit} method="post">
      {mode === 'signup' ? (
        <>
          <h2>Buat Akun SELIDIKI</h2>
          <p className="muted">
            Daftar untuk mengakses pemeriksaan nomor, rekening, tautan, serta pantau status akun Anda.
          </p>
          <label className="field">
            Nama lengkap
            <input
              name="full_name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              autoComplete="name"
              placeholder="Contoh: Budi Santoso"
            />
          </label>
          <label className="field">
            Alamat email
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              placeholder="nama@email.com"
            />
          </label>
          <label className="field">
            Kata sandi (minimal 8 karakter)
            <input
              name="password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder="Minimal 8 karakter"
            />
          </label>
          <label className="field">
            Ulangi kata sandi
            <input
              name="confirm_password"
              type="password"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
              placeholder="Ketik ulang kata sandi"
            />
          </label>
        </>
      ) : (
        <>
          <h2>Masuk ke Akun SELIDIKI</h2>
          <p className="muted">
            Gunakan email dan kata sandi terdaftar. Akun administrator (<code>admin@selidiki.id</code>) otomatis
            diarahkan ke Admin Panel.
          </p>
          <label className="field">
            Alamat email
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              placeholder="nama@email.com atau admin@selidiki.id"
            />
          </label>
          <label className="field">
            Kata sandi
            <input
              name="password"
              type="password"
              required
              maxLength={128}
              autoComplete="current-password"
              placeholder="Masukkan kata sandi"
            />
          </label>
        </>
      )}

      {error && (
        <p role="alert" className="note problem">
          {error}
        </p>
      )}

      <div className="form-actions">
        <button className="btn" disabled={busy}>
          {busy ? 'Memproses…' : mode === 'signup' ? 'Daftar Sekarang' : 'Masuk'}
        </button>
        {mode === 'signup' ? (
          <Link href="/login" className="text-link">
            Sudah punya akun? Masuk
          </Link>
        ) : (
          <Link href="/signup" className="text-link">
            Belum punya akun? Daftar
          </Link>
        )}
      </div>
    </form>
  );
}
