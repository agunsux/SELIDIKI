import { loginAdmin, loginBlocked, logoutAdmin, recordLoginFailure, validOrigin } from '@/lib/admin-session';
import { proxyError, readBody } from '@/lib/proxy';

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  if (!validOrigin(req)) return proxyError(403, 'Asal permintaan tidak valid.');
  const { action } = await params;
  const headers = { 'Cache-Control': 'private, no-store' };
  if (action === 'logout') { await logoutAdmin(); return Response.json({ ok: true }, { headers }); }
  if (action !== 'login') return proxyError(404, 'Tidak ditemukan.');
  if (loginBlocked()) return proxyError(429, 'Terlalu banyak percobaan. Coba lagi dalam lima menit.');
  let body;
  try { body = JSON.parse(await readBody(req)); }
  catch { return proxyError(400, 'Data login tidak valid.'); }
  if (loginBlocked()) return proxyError(429, 'Terlalu banyak percobaan. Coba lagi dalam lima menit.');
  if (!await loginAdmin(body.key)) { recordLoginFailure(); return proxyError(401, 'Kunci akses tidak valid.'); }
  return Response.json({ ok: true }, { headers });
}