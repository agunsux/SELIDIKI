import 'server-only';
import { cache } from 'react';
import { internalApiKey } from './proxy';

export type OjkEntityItem = {
  slug: string;
  name: string;
  aliases: string[];
  category: 'pinjol_ilegal' | 'investasi_ilegal' | 'gadai_ilegal';
  category_label: string;
  authority: string;
  status: string;
  risk_summary: string;
  domains: string[];
  release_period: string;
  source_reference: string;
  source_note: string;
};

export type OjkDirectoryResponse = {
  authority: string;
  referenceUrl: string;
  verificationChannels: string;
  curatedRelease: string;
  total: number;
  countsByCategory: {
    total: number;
    pinjol_ilegal: number;
    investasi_ilegal: number;
    gadai_ilegal: number;
  };
  items: OjkEntityItem[];
};

export type OjkEntityDetailResponse = {
  authority: string;
  referenceUrl: string;
  verificationChannels: string;
  curatedRelease: string;
  entity: OjkEntityItem;
  related: OjkEntityItem[];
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

function ssrHeaders(): Record<string, string> {
  const key = internalApiKey();
  return key ? { Accept: 'application/json', 'x-internal-api-key': key } : { Accept: 'application/json' };
}

function selectRelated(items: OjkEntityItem[], entity: OjkEntityItem): OjkEntityItem[] {
  const sameCategory = items.filter((item) => item.category === entity.category);
  const currentIndex = sameCategory.findIndex((item) => item.slug === entity.slug);
  const start = currentIndex >= 0 ? currentIndex : 0;
  const related: OjkEntityItem[] = [];
  for (let i = 1; i < sameCategory.length && related.length < 6; i += 1) {
    const candidate = sameCategory[(start + i) % sameCategory.length];
    if (candidate && candidate.slug !== entity.slug) related.push(candidate);
  }
  return related;
}

export async function readOjkDirectory(params?: {
  category?: string;
  q?: string;
  limit?: number;
}): Promise<OjkDirectoryResponse | null> {
  try {
    const hasFilter = Boolean(params?.category || params?.q);
    if (!hasFilter && (params?.limit ?? 300) <= 500) {
      const data = await readDetailDirectory();
      const limit = params?.limit ?? 300;
      return {
        ...data,
        items: data.items.slice(0, limit),
      };
    }
    const query = new URLSearchParams();
    if (params?.category) query.set('category', params.category);
    if (params?.q) query.set('q', params.q);
    query.set('limit', String(params?.limit ?? 300));
    const res = await fetch(new URL(`/api/v1/public/ojk-entities?${query}`, apiOrigin()), {
      method: 'GET',
      headers: ssrHeaders(),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    return (await res.json()) as OjkDirectoryResponse;
  } catch {
    return null;
  }
}

type PindarEntry = {
  id: string;
  name: string;
  legal_entity_name: string;
  entity_type: string;
  license_number: string;
  official_domains: string[];
  verified_as_of: string;
  source_reference: string;
};

export async function readPindarDirectory(q: string): Promise<{ items: PindarEntry[]; total: number } | null> {
  try {
    const params = new URLSearchParams({ category: 'pindar_ojk', q, limit: '250' });
    const response = await fetch(new URL(`/api/v1/public/verified-entities?${params}`, apiOrigin()), {
      headers: ssrHeaders(),
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.scope === 'regulatory_whitelist' && Array.isArray(data.items) ? data : null;
  } catch { return null; }
}

let cachedDirectory: { data: OjkDirectoryResponse; expires: number } | undefined;
let directoryRequest: Promise<OjkDirectoryResponse> | undefined;

async function readDetailDirectory(): Promise<OjkDirectoryResponse> {
  if (cachedDirectory && cachedDirectory.expires > Date.now()) return cachedDirectory.data;
  if (!directoryRequest) {
    directoryRequest = (async () => {
      const response = await fetch(new URL('/api/v1/public/ojk-entities?limit=500', apiOrigin()), {
        headers: ssrHeaders(),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
      });
      if (!response.ok) throw new Error(`OJK directory unavailable (${response.status})`);
      const data = await response.json() as OjkDirectoryResponse;
      if (!Array.isArray(data.items) || !Number.isInteger(data.total) || data.total < data.items.length) {
        throw new Error('Invalid OJK directory response');
      }
      cachedDirectory = { data, expires: Date.now() + 300_000 };
      return data;
    })().finally(() => { directoryRequest = undefined; });
  }
  return directoryRequest;
}

export const readOjkEntity = cache(async (slug: string): Promise<OjkEntityDetailResponse | null> => {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) {
    return null;
  }
  // Reuse one bounded, successful catalog response across distinct SSR pages.
  const directory = await readDetailDirectory();
  const entity = directory.items.find((item) => item.slug === slug);
  if (entity) {
    return {
      authority: directory.authority,
      referenceUrl: directory.referenceUrl,
      verificationChannels: directory.verificationChannels,
      curatedRelease: directory.curatedRelease,
      entity,
      related: selectRelated(directory.items, entity),
    };
  }
  // A truncated directory cannot prove an entity is absent.
  if (directory.items.length === directory.total) return null;
  const res = await fetch(new URL(`/api/v1/public/ojk-entities/${slug}`, apiOrigin()), {
    method: 'GET',
    headers: ssrHeaders(),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(3500),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OJK directory unavailable (${res.status})`);
  return (await res.json()) as OjkEntityDetailResponse;
});
