import { hasAdminSession } from '@/lib/admin-session';
import { blogApi } from '@/lib/blog-api';

export async function GET() {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
  if (!await hasAdminSession()) return Response.json({ error: 'Autentikasi diperlukan.' }, { status: 401, headers });
  try {
    const response = await blogApi('admin/whatsapp/status', undefined, true);
    if (response.ok) return Response.json(await response.json(), { headers });
  } catch { /* Never expose upstream errors or headers. */ }
  return Response.json({ error: 'Monitor tidak tersedia.' }, { status: 503, headers });
}