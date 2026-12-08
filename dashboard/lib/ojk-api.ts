import 'server-only';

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

export async function readOjkDirectory(params?: {
  category?: string;
  q?: string;
  limit?: number;
}): Promise<OjkDirectoryResponse | null> {
  try {
    const query = new URLSearchParams();
    if (params?.category) query.set('category', params.category);
    if (params?.q) query.set('q', params.q);
    query.set('limit', String(params?.limit ?? 300));
    const res = await fetch(new URL(`/api/v1/public/ojk-entities?${query}`, apiOrigin()), {
      method: 'GET',
      headers: { Accept: 'application/json' },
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
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.scope === 'regulatory_whitelist' && Array.isArray(data.items) ? data : null;
  } catch { return null; }
}

export async function readOjkEntity(slug: string): Promise<OjkEntityDetailResponse | null> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) {
    return null;
  }
  try {
    const res = await fetch(new URL(`/api/v1/public/ojk-entities/${slug}`, apiOrigin()), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    });
    if (res.status === 404 || !res.ok) return null;
    return (await res.json()) as OjkEntityDetailResponse;
  } catch {
    return null;
  }
}
