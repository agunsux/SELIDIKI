import 'server-only';
import { cookies } from 'next/headers';

export const SESSION_COOKIE_NAME = 'selidiki_session';

export type SessionUser = {
  id: number;
  email: string;
  full_name: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
};

function apiOrigin() {
  const base = new URL(process.env.SELIDIKI_API_BASE_URL?.trim() || 'http://127.0.0.1:3004');
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  ) {
    throw new Error('Invalid API origin');
  }
  return base;
}

export async function getSessionCookieValue(): Promise<string | null> {
  const value = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = await getSessionCookieValue();
  if (!token) return null;
  try {
    const res = await fetch(new URL('/api/v1/auth/me', apiOrigin()), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { authenticated?: boolean; user?: SessionUser };
    if (!data?.authenticated || !data.user) return null;
    return data.user;
  } catch {
    return null;
  }
}

export async function revokeSessionCookie(): Promise<void> {
  const token = await getSessionCookieValue();
  if (token) {
    try {
      await fetch(new URL('/api/v1/auth/logout', apiOrigin()), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      });
    } catch {
      // Best-effort backend session revocation
    }
  }
  (await cookies()).set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}
