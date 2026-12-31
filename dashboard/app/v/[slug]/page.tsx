import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { VerifiedSellerQr } from '@/components/verified-seller-qr';
import type { VerifiedSellerPublic } from '@/lib/contracts';
import { readMerchant, readVerifiedSeller } from '@/lib/proxy';

export const dynamic = 'force-dynamic';
export const maxDuration = 15;

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function formatDateId(iso: string | null): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return 'Terverifikasi Pilot';
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const clean = slug.toLowerCase();
  if (!SLUG_RE.test(clean) || clean.length > 100) {
    return { title: 'Profil Tidak Ditemukan', robots: { index: false, follow: false } };
  }
  const res = await Promise.resolve(readVerifiedSeller(clean)).catch(() => null);
  if (res?.ok) {
    const seller = (await res.json()) as VerifiedSellerPublic;
    return {
      title: `${seller.businessName} — Verified Seller SELIDIKI`,
      description: `Profil verifikasi pilot SELIDIKI untuk ${seller.businessName} (${seller.categoryLabel}). Data kontak & rekening ditampilkan tersamar sesuai UU PDP.`,
      alternates: { canonical: `/v/${encodeURIComponent(seller.slug)}` },
    };
  }
  return {
    title: 'Verifikasi Penjual — SELIDIKI',
    description: 'Periksa status verifikasi penjual di SELIDIKI.',
    alternates: { canonical: `/v/${encodeURIComponent(clean)}` },
  };
}

export default async function VerifiedSellerPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const slug = (await params).slug.toLowerCase();
  if (slug.length > 100 || !SLUG_RE.test(slug)) notFound();

  const res = await Promise.resolve(readVerifiedSeller(slug)).catch(() => null);
  if (res?.ok) {
    const seller = (await res.json()) as VerifiedSellerPublic;
    return (
      <article className="narrow stack">
        <header className="section-head">
          <p className="eyebrow">Verified Seller Badge · SELIDIKI</p>
          <h1>{seller.businessName}</h1>
          <p>
            {seller.categoryLabel}
            {seller.city ? ` · ${seller.city}` : ''}
          </p>
        </header>

        <section className="paper-card stack" aria-label="Status verifikasi penjual">
          <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="pill">{seller.verificationLabel}</span>
            <span className="muted text-sm">Diverifikasi: {formatDateId(seller.verifiedAt)}</span>
          </div>

          <div className="pair divider">
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>Nomor HP / WA Resmi (Tersamar)</p>
              <p className="mono" style={{ fontSize: '1.1rem', margin: '0.25rem 0 0' }}>
                <strong>{seller.maskedPhone}</strong>
              </p>
            </div>
            <div>
              <p className="eyebrow" style={{ margin: 0 }}>Rekening Resmi ({seller.bankCode}, Tersamar)</p>
              <p className="mono" style={{ fontSize: '1.1rem', margin: '0.25rem 0 0' }}>
                <strong>{seller.maskedAccount}</strong>
              </p>
            </div>
          </div>

          {seller.notesPublic && (
            <p className="note" style={{ margin: 0 }}>
              {seller.notesPublic}
            </p>
          )}

          {seller.platformLinks.length > 0 && (
            <div className="stack divider">
              <h3>Tautan Toko Resmi</h3>
              <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
                {seller.platformLinks.map((link) => (
                  <li key={link}>
                    <a href={link} target="_blank" rel="noopener noreferrer" className="text-link">
                      {link} ↗
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <VerifiedSellerQr slug={seller.slug} businessName={seller.businessName} />

          <p className="note warning" style={{ margin: 0 }}>
            {seller.disclaimer}
          </p>

          <div className="form-actions">
            <Link href="/check?mode=pretransfer" className="btn secondary">
              Cek Pra-Transfer
            </Link>
            <Link href="/lapor" className="btn secondary">
              Laporkan Anomali
            </Link>
            <Link href="/sanggah" className="btn secondary">
              Ajukan Sanggahan
            </Link>
          </div>
        </section>
      </article>
    );
  }

  // Backward-compatibility: legacy merchants remain reachable via /toko/[slug]
  const legacyRes = await Promise.resolve(readMerchant(slug)).catch(() => null);
  if (legacyRes?.ok) {
    permanentRedirect(`/toko/${slug}`);
  }

  notFound();
}
