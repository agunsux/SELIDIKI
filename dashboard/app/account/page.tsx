import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AccountLogoutButton } from '@/components/account-actions';
import { getSessionUser } from '@/lib/user-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Akun Saya',
  robots: { index: false, follow: false },
};

function formatWib(value: string | null) {
  if (!value) return 'Belum tercatat';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return 'Tidak tersedia';
  return (
    new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(date) + ' WIB'
  );
}

export default async function AccountPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login?next=/account');
  }

  return (
    <div className="stack">
      <header className="section-head">
        <p className="eyebrow">Akun Pengguna</p>
        <h1>Profil &amp; Sesi Aktif</h1>
        <p>Kelola akses akun SELIDIKI Anda dengan sesi terenkripsi berbasis HttpOnly cookie.</p>
      </header>

      <section className="paper-card narrow stack">
        <div className="form-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2>{user.full_name}</h2>
            <p className="mono muted">{user.email}</p>
          </div>
          <div className="form-actions">
            <span className="pill">{user.role === 'admin' ? 'ADMINISTRATOR' : 'PENGGUNA'}</span>
            <span className="pill">{user.status === 'active' ? 'AKTIF' : 'DITANGGUHKAN'}</span>
          </div>
        </div>

        <div className="pair divider">
          <div>
            <p className="eyebrow">Terdaftar pada</p>
            <p>{formatWib(user.created_at)}</p>
          </div>
          <div>
            <p className="eyebrow">Login terakhir</p>
            <p>{formatWib(user.last_login_at)}</p>
          </div>
        </div>

        <div className="form-actions divider">
          {user.role === 'admin' && (
            <Link href="/admin" className="btn">
              Buka Admin Panel
            </Link>
          )}
          <Link href="/check" className="btn secondary">
            Cek Nomor / Rekening / URL
          </Link>
          <Link href="/lapor" className="btn secondary">
            Laporkan Modus
          </Link>
          <AccountLogoutButton />
          {user.role !== 'admin' && <Link href="/hapus-akun" className="btn secondary">Hapus Akun</Link>}
        </div>
      </section>
    </div>
  );
}
