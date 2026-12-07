import { hasAdminSession } from '@/lib/admin-session';
import { blogApi } from '@/lib/blog-api';
import { proxyError } from '@/lib/proxy';
import { getSessionCookieValue, SESSION_COOKIE_NAME } from '@/lib/user-session';

export async function GET(req: Request) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  if (!(await hasAdminSession())) {
    return Response.json({ error: 'Autentikasi diperlukan.' }, { status: 401, headers });
  }

  const given = new URL(req.url).searchParams;
  const query = new URLSearchParams();
  for (const name of ['q', 'role', 'status', 'limit', 'offset']) {
    if (given.getAll(name).length > 1) return proxyError(400, 'Filter tidak valid.');
    if (given.has(name) && given.get(name)) query.set(name, given.get(name)!);
  }

  const sessionToken = await getSessionCookieValue();
  try {
    const response = await blogApi(
      `admin/users${query.size ? `?${query}` : ''}`,
      {
        method: 'GET',
        headers: sessionToken ? { Cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}` } : undefined,
      },
      true
    );
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      return Response.json(
        { error: payload?.message || payload?.error || 'Gagal memuat daftar pengguna.' },
        { status: response.status >= 500 ? 502 : response.status, headers }
      );
    }
    return Response.json(await response.json(), { status: 200, headers });
  } catch {
    return Response.json({ error: 'Layanan pengguna sedang tidak tersedia.' }, { status: 502, headers });
  }
}
