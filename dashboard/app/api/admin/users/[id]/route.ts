import { hasAdminSession, validOrigin } from '@/lib/admin-session';
import { blogApi } from '@/lib/blog-api';
import { proxyError, readBody } from '@/lib/proxy';
import { getSessionCookieValue, SESSION_COOKIE_NAME } from '@/lib/user-session';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Context) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  if (!(await hasAdminSession())) {
    return Response.json({ error: 'Autentikasi diperlukan.' }, { status: 401, headers });
  }
  if (!validOrigin(req)) {
    return proxyError(403, 'Asal permintaan tidak valid.');
  }

  const { id } = await params;
  if (!/^[1-9]\d{0,14}$/.test(id)) {
    return proxyError(400, 'ID pengguna tidak valid.');
  }

  let body: string;
  try {
    body = await readBody(req);
  } catch (err) {
    return proxyError(err instanceof Error && err.message === '413' ? 413 : 400, 'Data tidak valid.');
  }

  const sessionToken = await getSessionCookieValue();
  try {
    const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sessionToken) reqHeaders.Cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}`;
    const response = await blogApi(
      `admin/users/${id}`,
      { method: 'PATCH', body, headers: reqHeaders },
      true
    );
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return Response.json(
        { error: payload?.message || payload?.error || 'Gagal memperbarui pengguna.' },
        { status: response.status >= 500 ? 502 : response.status, headers }
      );
    }
    return Response.json(payload, { status: 200, headers });
  } catch {
    return Response.json({ error: 'Layanan pengguna sedang tidak tersedia.' }, { status: 502, headers });
  }
}
