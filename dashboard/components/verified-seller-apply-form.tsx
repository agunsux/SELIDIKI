'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ApiError, api, errorText } from '@/lib/client';

type BankItem = { lookup_code?: string; name?: string; short_name?: string; can_lookup?: boolean };
type ApplyResponse = {
  id: string;
  slug: string;
  status: string;
  businessName: string;
  maskedPhone: string;
  bankCode: string;
  maskedAccount: string;
  profileUrl: string;
  message: string;
};

const CATEGORIES = [
  ['umkm', 'UMKM'],
  ['jastip', 'Jasa Titip (Jastip)'],
  ['gadget', 'Gadget & Elektronik'],
  ['otomotif', 'Otomotif'],
  ['jasa', 'Jasa'],
  ['lainnya', 'Lainnya'],
] as const;

export function VerifiedSellerApplyForm() {
  const [banks, setBanks] = useState<BankItem[]>([]);
  const [businessName, setBusinessName] = useState('');
  const [slug, setSlug] = useState('');
  const [category, setCategory] = useState('umkm');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [bankCode, setBankCode] = useState('BCA');
  const [accountNumber, setAccountNumber] = useState('');
  const [platformLinks, setPlatformLinks] = useState('');
  const [notesPublic, setNotesPublic] = useState('');
  const [applicantContact, setApplicantContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<ApplyResponse | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<{ items?: BankItem[] }>('public/banks', 'GET', undefined, undefined, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && Array.isArray(res.items)) {
          setBanks(res.items.filter((b) => b.can_lookup && b.lookup_code));
        }
      })
      .catch(() => {
        // Fallback options stay usable
      });
    return () => controller.abort();
  }, []);

  function suggestSlug(name: string) {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 64);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const links = platformLinks
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api<ApplyResponse>('public/sellers/apply', 'POST', {
        businessName: businessName.trim(),
        slug: slug.trim().toLowerCase(),
        category,
        city: city.trim() || undefined,
        phone: phone.trim(),
        bankCode,
        accountNumber: accountNumber.replace(/\D/g, ''),
        platformLinks: links,
        notesPublic: notesPublic.trim() || undefined,
        applicantContact: applicantContact.trim() || undefined,
        verificationTier: 'pilot_basic',
      });
      setReceipt(res);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Slug toko sudah dipakai. Silakan pilih slug lain.');
      } else {
        setError(errorText(err));
      }
    } finally {
      setBusy(false);
    }
  }

  if (receipt) {
    return (
      <section className="paper-card stack" role="status">
        <p className="eyebrow">Pengajuan Diterima · Menunggu Tinjauan</p>
        <h2>{receipt.businessName}</h2>
        <p>{receipt.message}</p>
        <p>
          Alamat profil nanti: <strong className="mono">{receipt.profileUrl}</strong>
        </p>
        <p className="muted text-sm">
          Tampilan publik tersamar: <span className="mono">{receipt.maskedPhone}</span> ·{' '}
          <span className="mono">{receipt.maskedAccount}</span>
        </p>
        <div className="form-actions">
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setReceipt(null);
              setBusinessName('');
              setSlug('');
              setPhone('');
              setAccountNumber('');
              setPlatformLinks('');
              setNotesPublic('');
              setApplicantContact('');
            }}
          >
            Ajukan Toko Lain
          </button>
          <Link href="/check" className="btn">
            Kembali ke SELIDIKI Check
          </Link>
        </div>
      </section>
    );
  }

  const fallbackBanks: BankItem[] = [
    { lookup_code: 'BCA', short_name: 'BCA' },
    { lookup_code: 'BRI', short_name: 'BRI' },
    { lookup_code: 'BNI', short_name: 'BNI' },
    { lookup_code: 'MANDIRI', short_name: 'Mandiri' },
    { lookup_code: 'BSI', short_name: 'BSI' },
    { lookup_code: 'SEABANK', short_name: 'SeaBank' },
    { lookup_code: 'JAGO', short_name: 'Bank Jago' },
    { lookup_code: 'DANA', short_name: 'DANA' },
    { lookup_code: 'OVO', short_name: 'OVO' },
    { lookup_code: 'GOPAY', short_name: 'GoPay' },
  ];
  const bankOptions = banks.length > 0 ? banks : fallbackBanks;

  return (
    <form className="paper-card stack" onSubmit={onSubmit}>
      <div>
        <p className="eyebrow">Pilot Gratis · Rp 0</p>
        <h2>Formulir Pengajuan Verified Seller Badge</h2>
        <p className="muted text-sm">
          Tidak perlu mengunggah KTP atau NIK. Nomor HP &amp; nomor rekening hanya disimpan sebagai hash HMAC-SHA256 dan ditampilkan tersamar pada halaman publik <code>selidiki.id/v/[slug]</code>.
        </p>
      </div>

      <label className="field">
        Nama Usaha / Lapak Online
        <input
          required
          minLength={2}
          maxLength={120}
          value={businessName}
          onChange={(e) => {
            setBusinessName(e.target.value);
            if (!slug) setSlug(suggestSlug(e.target.value));
          }}
          placeholder="Contoh: Jastip Bandung Amanah"
        />
      </label>

      <label className="field">
        Slug URL Publik (selidiki.id/v/...)
        <input
          required
          minLength={3}
          maxLength={64}
          pattern="[a-z0-9]+(?:\x2d[a-z0-9]+)*"
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase())}
          placeholder="jastip-bandung-amanah"
        />
      </label>

      <div className="pair">
        <label className="field">
          Kategori Usaha
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Kota Domisili (opsional)
          <input
            maxLength={80}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Contoh: Bandung"
          />
        </label>
      </div>

      <div className="pair">
        <label className="field">
          Bank / E-Wallet Resmi
          <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} required>
            {bankOptions.map((b) => (
              <option key={b.lookup_code} value={b.lookup_code}>
                {b.short_name || b.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Nomor Rekening Resmi
          <input
            required
            inputMode="numeric"
            autoComplete="off"
            maxLength={32}
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="Disimpan ter-hash & tersamar"
          />
        </label>
      </div>

      <div className="pair">
        <label className="field">
          Nomor HP / WhatsApp Resmi
          <input
            required
            type="tel"
            autoComplete="off"
            maxLength={32}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Contoh: 0812-3456-7890"
          />
        </label>
        <label className="field">
          Kontak Konfirmasi Admin (opsional, di-hash)
          <input
            autoComplete="off"
            maxLength={120}
            value={applicantContact}
            onChange={(e) => setApplicantContact(e.target.value)}
            placeholder="Email atau WA pemilik (tidak dipublikasikan)"
          />
        </label>
      </div>

      <label className="field">
        Tautan Toko / Media Sosial HTTPS (opsional, 1 per baris, maks. 5)
        <textarea
          rows={3}
          maxLength={1500}
          value={platformLinks}
          onChange={(e) => setPlatformLinks(e.target.value)}
          placeholder="https://instagram.com/tokosaya"
        />
      </label>

      <label className="field">
        Catatan Publik Singkat (opsional)
        <input
          maxLength={240}
          value={notesPublic}
          onChange={(e) => setNotesPublic(e.target.value)}
          placeholder="Contoh: Melayani order hanya lewat nomor WA resmi di atas"
        />
      </label>

      {error && (
        <p className="note problem" role="alert">
          {error}
        </p>
      )}

      <div className="form-actions">
        <button className="btn accent" type="submit" disabled={busy}>
          {busy ? 'Mengirim…' : 'Ajukan Pilot Verified Seller (Gratis)'}
        </button>
      </div>

      <p className="muted text-sm" style={{ margin: 0 }}>
        Dengan mengajukan, Anda menyetujui penampilan data tersamar sesuai{' '}
        <Link href="/privacy" className="text-link">Kebijakan Privasi (UU PDP)</Link>.
      </p>
    </form>
  );
}
