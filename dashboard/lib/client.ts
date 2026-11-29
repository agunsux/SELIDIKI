import type { EntityInput } from './contracts';

export class ApiError extends Error {
  constructor(public status: number) {
    super(({ 400: 'Periksa kembali data yang Anda isi.', 401: 'Token diperlukan atau sudah tidak berlaku.', 403: 'Anda tidak memiliki akses.', 404: 'Data tidak ditemukan.', 409: 'Data sudah tercatat.', 413: 'Data terlalu besar.', 422: 'Periksa kembali isian yang belum sesuai.', 429: 'Terlalu banyak permintaan. Coba lagi nanti.' } as Record<number,string>)[status] || 'Layanan sedang tidak tersedia. Coba lagi nanti.');
  }
}
export async function api<T>(path: string, method = 'GET', body?: object, token?: string, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token?.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  const res = await fetch(`/api/selidiki/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal });
  if (!res.ok) throw new ApiError(res.status);
  return res.json();
}
export const errorText = (error: unknown) => error instanceof ApiError ? error.message : 'Koneksi terputus. Coba lagi.';

// One-shot in-memory navigation only: never place raw identifiers in URLs or browser storage.
let pending: { path: string; input: EntityInput; expires: number } | undefined;
export function prefill(path: string, input: EntityInput) {
  pending = { path, input: { ...input }, expires: Date.now() + 15_000 };
  const current = pending;
  setTimeout(() => { if (pending === current) pending = undefined; }, 15_000);
}
export function takePrefill(path: string) {
  if (!pending || pending.path !== path || pending.expires < Date.now()) return;
  const { input } = pending;
  pending = undefined;
  return input;
}