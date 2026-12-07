import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/auth-form';
import { getSessionUser } from '@/lib/user-session';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Masuk Akun',
  robots: { index: false, follow: false },
};

export default async function LoginPage({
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
        <p className="eyebrow">Akun / Autentikasi</p>
        <h1>Masuk ke SELIDIKI</h1>
        <p>Masuk menggunakan email dan kata sandi Anda, atau akun administrator untuk membuka Admin Panel.</p>
      </header>
      <AuthForm mode="login" nextPath={params?.next} />
    </>
  );
}
