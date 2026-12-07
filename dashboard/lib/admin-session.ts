import 'server-only';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { getSiteOrigin } from './site-url';
import { internalApiKey } from './proxy';
import { getSessionUser, revokeSessionCookie } from './user-session';

const name = '__Host-selidiki-editor';
const ttl = 4 * 3600;
const options = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/' };
const credential = () => process.env.ADMIN_API_KEY?.trim() || internalApiKey();
const hash = (text: string) => createHash('sha256').update(text).digest();
const signature = (payload: string, key: string) => createHmac('sha256', key).update(`selidiki-editor:v1:${payload}`).digest('base64url');

export function validOrigin(req: Request) { return req.headers.get('origin') === getSiteOrigin(); }

export type AdminIdentity = {
  source: 'account' | 'internal_key';
  email: string;
  fullName: string;
  id: number | null;
};

async function hasLegacyAdminCookie() {
  const key = credential();
  const value = (await cookies()).get(name)?.value;
  if (!key || !value || !/^\d{10}\.[\w-]{22}\.[\w-]{43}$/.test(value)) return false;
  const [expires, nonce, mac] = value.split('.');
  const now = Math.floor(Date.now() / 1000);
  return Number(expires) > now && Number(expires) <= now + ttl
    && timingSafeEqual(hash(mac), hash(signature(`${expires}.${nonce}`, key)));
}

export async function getAdminIdentity(): Promise<AdminIdentity | null> {
  const user = await getSessionUser();
  if (user && user.role === 'admin' && user.status === 'active') {
    return {
      source: 'account',
      email: user.email,
      fullName: user.full_name,
      id: user.id,
    };
  }
  if (await hasLegacyAdminCookie()) {
    return {
      source: 'internal_key',
      email: 'admin@selidiki.id',
      fullName: 'Administrator Internal',
      id: null,
    };
  }
  return null;
}

export async function hasAdminSession() {
  return Boolean(await getAdminIdentity());
}

export async function loginAdmin(candidate: unknown) {
  const key = credential();
  if (!key || !internalApiKey() || typeof candidate !== 'string' || candidate.length > 1024
    || !timingSafeEqual(hash(candidate.trim()), hash(key))) return false;
  const payload = `${Math.floor(Date.now() / 1000) + ttl}.${randomBytes(16).toString('base64url')}`;
  (await cookies()).set(name, `${payload}.${signature(payload, key)}`, { ...options, maxAge: ttl });
  return true;
}

export async function logoutAdmin() {
  (await cookies()).set(name, '', { ...options, maxAge: 0 });
  await revokeSessionCookie();
}

let windowEnd = 0;
let failures = 0;
export function loginBlocked() {
  if (Date.now() >= windowEnd) { failures = 0; windowEnd = Date.now() + 5 * 60000; }
  return failures >= 20;
}
export function recordLoginFailure() { failures += 1; }