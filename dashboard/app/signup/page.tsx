import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/auth-form';
import { getSessionUser } from '@/lib/user-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Daftar Akun',
  robots: { index: false, follow: false },
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const user = await getSessionUser();
  if (user) {
    redirect(user.role === 'admin' ? '/admin' : '/account');
  }
  const params = await searchParams;
  return (
    <>
      <header className="section-head">
        <p className="eyebrow">Akun / Pendaftaran</p>
        <h1>Daftar Akun Baru</h1>
        <p>Buat akun pengguna SELIDIKI untuk cek entitas, lapor modus, dan akses portal akun.</p>
      </header>
      <AuthForm mode="signup" nextPath={params?.next} />
    </>
  );
}
