import 'server-only';
import { hasAdminSession } from './admin-session';
import { getSessionCookieValue, SESSION_COOKIE_NAME } from './user-session';

const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };
const radarCache = { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' };
export const proxyError = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const idPattern = /^(?:\d{1,15}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i;
const consumer = new Set([
  'entity/check',
  'scam/analyze',
  'reports',
  'disputes',
  'waitlist',
  'search/universal',
  'merchants/apply',
  'check/pre-transfer',
  'public/sellers/apply',
]);
const MAX_BODY = 64 * 1024;
const UPSTREAM_TIMEOUT_MS = 10_000;
const upstreamErrors: Record<number, string> = {
  400: 'DATA_TIDAK_VALID',
  401: 'MASUK_DIPERLUKAN',
  403: 'AKSES_DITOLAK',
  404: 'TIDAK_DITEMUKAN',
  409: 'DATA_DUPLIKAT',
  422: 'DATA_TIDAK_VALID',
  429: 'BATAS_PERMINTAAN',
};

function extractClientIp(req?: Request) {
  if (!req) return undefined;
  const xff = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const realIp = req.headers.get('x-real-ip')?.trim();
  const candidate = xff || realIp;
  if (candidate && /^[0-9a-fA-F:.]{3,45}$/.test(candidate)) return candidate;
  return undefined;
}

export async function readBody(req: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') || '')) throw new Error('415');
  if (Number(req.headers.get('content-length')) > MAX_BODY) throw new Error('413');
  if (!req.body) throw new Error('400');
  const reader = req.body.getReader();
  let size = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); throw new Error('413'); }
      body += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(body + decoder.decode());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('400');
    return JSON.stringify(data);
  } finally { reader.releaseLock(); }
}

export function internalApiKey() { return process.env.SELIDIKI_INTERNAL_API_KEY?.trim(); }

async function upstream(
  path: string,
  method: string,
  admin: boolean,
  bearer?: string,
  body?: string,
  clientIp?: string,
  responseHeaders: Record<string, string> = noStore,
  useInternalAdminKey = false,
  cookieHeader?: string
) {
  const key = internalApiKey();
  const base = process.env.SELIDIKI_API_BASE_URL?.trim();
  const publicReadOnly =
    method === 'GET' &&
    (['openapi.json', 'radar', 'stats/public', 'public/config', 'public/banks'].includes(path) ||
      path.startsWith('public/scam-directory') ||
      path.startsWith('public/merchants/') ||
      path.startsWith('public/sellers/'));
  if (!base || (!admin && !publicReadOnly && !key) || (useInternalAdminKey && !key)) return proxyError(503, 'LAYANAN_BELUM_SIAP');
  let origin: URL;
  try { origin = new URL(base); }
  catch { return proxyError(503, 'LAYANAN_BELUM_SIAP'); }
  if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/') {
    return proxyError(503, 'LAYANAN_BELUM_SIAP');
  }
  const deadline = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  try {
    const headers = new Headers({ Accept: 'application/json' });
    if (!admin && key) headers.set('X-API-Key', key);
    if ((useInternalAdminKey || (publicReadOnly && !clientIp)) && key) headers.set('x-internal-api-key', key);
    if (bearer) headers.set('Authorization', bearer);
    if (cookieHeader) headers.set('Cookie', cookieHeader);
    if (clientIp) headers.set('X-Forwarded-For', clientIp);
    if (body) headers.set('Content-Type', 'application/json');
    const res = await fetch(new URL(`/api/v1/${path}`, origin), {
      method, body, headers, cache: 'no-store', redirect: 'error', signal: deadline,
    });
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
      void res.body?.cancel().catch(() => {});
      if (res.status === 503) return proxyError(503, 'LAYANAN_BELUM_SIAP');
      if (res.status === 504) return proxyError(504, 'LAYANAN_TIMEOUT');
      if (res.status >= 400 && res.status < 500) return proxyError(res.status, upstreamErrors[res.status] || 'LAYANAN_GAGAL');
      return proxyError(502, 'LAYANAN_GAGAL');
    }
    return Response.json(await res.json(), { status: res.status, headers: responseHeaders });
  } catch {
    return deadline.aborted ? proxyError(504, 'LAYANAN_TIMEOUT') : proxyError(502, 'LAYANAN_GAGAL');
  }
}

export function readMerchant(slug: string, bearer?: string) {
  if (slug.length > 100 || !slugPattern.test(slug)) return proxyError(404, 'TIDAK_DITEMUKAN');
  return upstream(`public/merchants/${slug}`, 'GET', false, bearer);
}

export function readVerifiedSeller(slug: string) {
  if (slug.length > 64 || !slugPattern.test(slug)) return proxyError(404, 'TIDAK_DITEMUKAN');
  return upstream(`public/sellers/${slug}`, 'GET', false, undefined, undefined, undefined, radarCache);
}

export function readPublicConfig() { return upstream('public/config', 'GET', false); }

export async function readRadarSummary() {
  return upstream('radar', 'GET', false, undefined, undefined, undefined, radarCache);
}

export async function readPublicStats() {
  return upstream('stats/public', 'GET', false, undefined, undefined, undefined, radarCache);
}

export async function readScamDirectory(params: Record<string, string | number | undefined> = {}) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && String(v).trim() !== '') query.set(k, String(v).trim());
  }
  const suffix = query.size ? `?${query}` : '';
  return upstream(`public/scam-directory${suffix}`, 'GET', false, undefined, undefined, undefined, radarCache);
}

export async function readAdminMetrics() {
  if (!(await hasAdminSession())) return proxyError(401, 'MASUK_DIPERLUKAN');
  const sessionToken = await getSessionCookieValue();
  const cookieHeader = sessionToken ? `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}` : undefined;
  return upstream('admin/metrics', 'GET', true, undefined, undefined, undefined, noStore, true, cookieHeader);
}

export async function dispatch(req: Request, segments: string[]) {
  const [first, topic, id] = segments;
  const method = req.method;
  const admin = first === 'admin';
  const clientIp = extractClientIp(req);
  const bearer = /^Bearer [A-Za-z0-9._~-]+$/i.test(req.headers.get('authorization') || '') ? req.headers.get('authorization')! : undefined;
  if (method === 'GET' && segments.length === 1 && first === 'openapi.json') return upstream('openapi.json', 'GET', true, undefined, undefined, clientIp);
  if (method === 'GET' && segments.length === 1 && first === 'radar') return upstream('radar', 'GET', false, undefined, undefined, clientIp, radarCache);
  if (method === 'GET' && segments.length === 2 && first === 'stats' && topic === 'public') return upstream('stats/public', 'GET', false, undefined, undefined, clientIp, radarCache);
  if (method === 'GET' && segments.length === 2 && first === 'merchants') {
    return topic.length <= 100 && slugPattern.test(topic) ? upstream(`merchants/${topic}`, 'GET', false, bearer, undefined, clientIp) : proxyError(404, 'TIDAK_DITEMUKAN');
  }
  if (method === 'GET' && segments.length === 2 && first === 'public' && ['config', 'banks'].includes(topic)) return upstream(`public/${topic}`, 'GET', false, undefined, undefined, clientIp);
  if (method === 'GET' && segments.length === 2 && first === 'public' && topic === 'scam-directory') {
    const allowed = new URLSearchParams();
    const given = new URL(req.url).searchParams;
    for (const key of ['type', 'category', 'q', 'limit', 'offset']) {
      if (given.getAll(key).length > 1) return proxyError(400, 'DATA_TIDAK_VALID');
      if (given.has(key)) allowed.set(key, given.get(key)!);
    }
    return upstream(`public/scam-directory${allowed.size ? `?${allowed}` : ''}`, 'GET', false, undefined, undefined, clientIp, radarCache);
  }
  if (method === 'GET' && segments.length === 3 && first === 'public' && topic === 'sellers') {
    return id && id.length <= 64 && slugPattern.test(id)
      ? upstream(`public/sellers/${id}`, 'GET', false, undefined, undefined, clientIp, radarCache)
      : proxyError(404, 'TIDAK_DITEMUKAN');
  }
  const queue = admin && (topic === 'reports' || topic === 'disputes' || topic === 'merchants' || topic === 'sellers');
  const readQueue = method === 'GET' && queue && segments.length === 2;
  const readAdminData = method === 'GET' && admin && segments.length === 2 && (topic === 'metrics' || topic === 'api-keys');
  const patchQueue = method === 'PATCH' && admin && idPattern.test(id || '') && ((['reports', 'disputes', 'api-keys'].includes(topic) && segments.length === 3) || ((topic === 'merchants' || topic === 'sellers') && segments.length === 4 && segments[3] === 'status'));
  const write =
    method === 'POST' &&
    (consumer.has(segments.join('/')) ||
      (admin && segments.length === 2 && (topic === 'merchants' || topic === 'api-keys')) ||
      (admin && segments.length === 3 && topic === 'reports' && id === 'bulk-import'));
  if (!readQueue && !readAdminData && !patchQueue && !write) return proxyError(404, 'TIDAK_DITEMUKAN');
  let useInternalAdminKey = false;
  let cookieHeader: string | undefined;
  if (admin && !bearer) {
    if (method !== 'GET' && req.headers.get('sec-fetch-site') === 'cross-site') return proxyError(403, 'AKSES_DITOLAK');
    if (!(await hasAdminSession())) return proxyError(401, 'MASUK_DIPERLUKAN');
    useInternalAdminKey = true;
    const sessionToken = await getSessionCookieValue();
    if (sessionToken) cookieHeader = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}`;
  }
  if (method === 'POST' && first === 'reports' && segments.length === 1 && !bearer) {
    const origin = req.headers.get('origin');
    const host = req.headers.get('host');
    if (req.headers.get('sec-fetch-site') === 'cross-site' || (origin && origin !== new URL(req.url).origin && origin !== `https://${host}`)) {
      return proxyError(403, 'AKSES_DITOLAK');
    }
    const sessionToken = await getSessionCookieValue();
    if (sessionToken) cookieHeader = `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionToken)}`;
  }
  const query = new URLSearchParams();
  if (readQueue) {
    const given = new URL(req.url).searchParams;
    for (const name of ['status', 'limit']) {
      if (given.getAll(name).length > 1) return proxyError(400, 'DATA_TIDAK_VALID');
      if (given.has(name)) query.set(name, given.get(name)!);
    }
  }
  let body: string | undefined;
  if (method !== 'GET') {
    try { body = await readBody(req); }
    catch (err) {
      const status = err instanceof Error && ['413', '415'].includes(err.message) ? Number(err.message) : 400;
      return proxyError(status, status === 413 ? 'DATA_TERLALU_BESAR' : 'DATA_TIDAK_VALID');
    }
  }
  return upstream(
    segments.join('/') + (query.size ? `?${query}` : ''),
    method,
    admin,
    bearer,
    body,
    clientIp,
    noStore,
    useInternalAdminKey,
    cookieHeader
  );
}
