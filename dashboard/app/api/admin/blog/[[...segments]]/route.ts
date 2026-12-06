import { hasAdminSession, validOrigin } from '@/lib/admin-session';
import { blogApi } from '@/lib/blog-api';
import { proxyError, readBody } from '@/lib/proxy';

type Context = { params: Promise<{ segments?: string[] }> };
async function handler(req: Request, { params }: Context) {
  if (!await hasAdminSession()) return proxyError(401, 'Sesi berakhir. Silakan masuk kembali.');
  const { method } = req;
  if (method !== 'GET' && !validOrigin(req)) return proxyError(403, 'Asal permintaan tidak valid.');
  const { segments = [] } = await params;
  const target = segments.join('/');
  const id = /^[1-9]\d{0,14}$/;
  const allowed = method === 'GET' ? !target || target === 'logs' || id.test(target)
    : method === 'PUT' || method === 'DELETE' ? id.test(target)
    : method === 'POST' && (!target || target === 'publish-due' || /^[1-9]\d{0,14}\/(publish-now|unpublish)$/.test(target));
  if (!allowed) return proxyError(404, 'Tidak ditemukan.');
  const query = new URLSearchParams();
  if (method === 'GET' && !target) {
    const given = new URL(req.url).searchParams;
    for (const name of ['status', 'category', 'q', 'limit', 'offset']) {
      if (given.getAll(name).length > 1) return proxyError(400, 'Filter tidak valid.');
      if (given.has(name)) query.set(name, given.get(name)!);
    }
  }
  let body;
  if (method === 'PUT' || (method === 'POST' && (!target || target.endsWith('/unpublish')))) {
    try { body = await readBody(req); }
    catch (err) { return proxyError(err instanceof Error && err.message === '413' ? 413 : 400, 'Isi permintaan tidak valid atau terlalu besar.'); }
  }
  try {
    const response = await blogApi(`admin/blog${target ? `/${target}` : ''}${query.size ? `?${query}` : ''}`, {
      method, body, headers: body ? { 'Content-Type': 'application/json' } : undefined,
    }, true);
    if (response.status >= 500) return proxyError(502, 'Layanan blog sedang tidak tersedia.');
    const headers = { 'Cache-Control': 'private, no-store' };
    if (response.status === 204) return new Response(null, { status: 204, headers });
    return Response.json(await response.json(), { status: response.status, headers });
  } catch { return proxyError(502, 'Layanan blog sedang tidak tersedia.'); }
}

export { handler as GET, handler as POST, handler as PUT, handler as DELETE };