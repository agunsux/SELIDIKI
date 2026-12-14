'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, ApiError, errorText } from '@/lib/client';
import { banks, categories } from '@/lib/contracts';

const storageKey = 'selidiki-moderator';
const reportQueue = 'admin/reports?status=PENDING';
type Tab = 'reports' | 'disputes' | 'merchants' | 'metrics' | 'api-keys';
type Item = { id: string | number; entity: { maskedDisplay: string | null }; created_at: string };
type Report = Item & { category: string; province: string | null; evidenceMetadata: unknown; evidenceRef: string | null };
type Dispute = Item & { reason: string; evidence_ref: string | null };
type AuditLog = {
  id: string;
  action: string;
  actor_id: string | null;
  target_type: string;
  target_id: string;
  details: Record<string, unknown> | null;
  created_at: string;
};
type OpsMetrics = {
  generatedAt: string;
  billingPeriod: string;
  lookupsTotal: number;
  lookupsLast7d: number;
  reportsTotal: number;
  reportsPending: number;
  reportsApproved: number;
  reportsRejected: number;
  disputesOpen: number;
  disputesResolvedCleared: number;
  merchantsActive: number;
  b2bKeysActive: number;
  b2bLookupsThisMonth: number;
  botStats?: {
    totalThisMonth: number;
    telegramThisMonth: number;
    whatsappThisMonth: number;
    quotaBlockedThisMonth: number;
  };
  monthlyAutomation?: {
    scheduleLabel: string;
    nextScheduledAt: string;
    lastRunAt: string | null;
    lastRunStatus: string;
    lastProvider: string;
    providerStatus: 'ACTIVE' | 'WAITING_GITHUB_SECRET';
    stagingRows: number;
    stagingCandidates: number;
    promotedActive: number;
    phonesDecayed: number;
  };
  recentAuditLogs: AuditLog[];
};
type ApiKeyItem = {
  id: string;
  clientName: string;
  contactEmail: string;
  plan: 'PILOT' | 'UMKM_100' | 'BUSINESS_500' | 'CUSTOM';
  keyPrefix: string;
  monthlyQuota: number;
  status: 'ACTIVE' | 'REVOKED';
  createdAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  usedCount: number;
  remainingCount: number;
};

const planDefaults: Record<ApiKeyItem['plan'], number> = {
  PILOT: 100,
  UMKM_100: 100,
  BUSINESS_500: 500,
  CUSTOM: 100,
};

export function Moderation({ sessionAuthenticated = false }: { sessionAuthenticated?: boolean } = {}) {
  const [token, setToken] = useState('');
  const [tab, setTab] = useState<Tab>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [metrics, setMetrics] = useState<OpsMetrics | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [createdKey, setCreatedKey] = useState<{ apiKey: string; clientName: string } | null>(null);
  const [keyCopied, setKeyCopied] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<ApiKeyItem['plan']>('UMKM_100');
  const [quotaInput, setQuotaInput] = useState('100');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [merchant, setMerchant] = useState('');
  const [origin, setOrigin] = useState('');
  const [refresh, setRefresh] = useState(0);
  const epoch = useRef(0);

  useEffect(() => {
    try { setToken(sessionStorage.getItem(storageKey) || ''); } catch {}
    setOrigin(location.origin);
  }, []);

  function logout() {
    epoch.current++;
    try { sessionStorage.removeItem(storageKey); } catch {}
    setToken('');
    setReports([]);
    setDisputes([]);
    setMetrics(null);
    setApiKeys([]);
    setCreatedKey(null);
    setConfirmRevokeId(null);
    setMerchant('');
    setNotice('');
    setError('');
    setBusy(false);
    setLoading(false);
    setTab('reports');
  }

  function failure(err: unknown) {
    if (err instanceof ApiError && [401, 403].includes(err.status)) logout();
    setError(errorText(err));
  }

  const isAuthenticated = sessionAuthenticated || Boolean(token);

  useEffect(() => {
    if (!isAuthenticated || tab === 'merchants') return;
    const ctrl = new AbortController();
    setLoading(true);
    let query: Promise<void>;
    if (tab === 'reports') {
      query = api<{ reports: Report[] }>(reportQueue, 'GET', undefined, token, ctrl.signal)
        .then(r => { if (!ctrl.signal.aborted) setReports(r.reports); });
    } else if (tab === 'disputes') {
      query = api<{ disputes: Dispute[] }>('admin/disputes?status=OPEN', 'GET', undefined, token, ctrl.signal)
        .then(r => { if (!ctrl.signal.aborted) setDisputes(r.disputes); });
    } else if (tab === 'metrics') {
      query = api<OpsMetrics>('admin/metrics', 'GET', undefined, token, ctrl.signal)
        .then(r => { if (!ctrl.signal.aborted) setMetrics(r); });
    } else {
      query = api<{ apiKeys: ApiKeyItem[] }>('admin/api-keys', 'GET', undefined, token, ctrl.signal)
        .then(r => { if (!ctrl.signal.aborted) setApiKeys(r.apiKeys); });
    }
    query
      .catch(err => {
        if (!ctrl.signal.aborted) {
          setReports([]);
          setDisputes([]);
          setMetrics(null);
          setApiKeys([]);
          failure(err);
        }
      })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [isAuthenticated, token, tab, refresh]);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const candidate = String(new FormData(form).get('token') || '').trim();
    setBusy(true);
    setError('');
    try {
      const data = await api<{ reports: Report[] }>(reportQueue, 'GET', undefined, candidate);
      try { sessionStorage.setItem(storageKey, candidate); } catch {
        setError('Penyimpanan sesi diblokir. Aktifkan penyimpanan sesi untuk masuk.');
        return;
      }
      form.reset();
      setReports(data.reports);
      setToken(candidate);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function perform<T>(path: string, method: string, data: object, onSuccess: (r: T) => void) {
    const started = epoch.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api<T>(path, method, data, token);
      if (epoch.current === started) onSuccess(result);
    } catch (err) {
      if (epoch.current === started) {
        failure(err);
        setRefresh(n => n + 1);
      }
    } finally {
      if (epoch.current === started) setBusy(false);
    }
  }

  function handleReport(e: FormEvent<HTMLFormElement>, id: Item['id']) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!submitter) return;
    const fields = new FormData(e.currentTarget);
    void perform(`admin/reports/${id}`, 'PATCH', {
      status: submitter.value,
      scoreDelta: Number(fields.get('delta')),
      note: fields.get('note'),
    }, () => {
      setReports(rows => rows.filter(item => item.id !== id));
      setNotice('Keputusan laporan tersimpan.');
    });
  }

  function handleDispute(e: FormEvent<HTMLFormElement>, id: Item['id']) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (!submitter) return;
    void perform(`admin/disputes/${id}`, 'PATCH', {
      status: submitter.value,
      adminNote: new FormData(e.currentTarget).get('note'),
    }, () => {
      setDisputes(rows => rows.filter(item => item.id !== id));
      setNotice('Keputusan sanggahan tersimpan.');
    });
  }

  function handleCreateApiKey(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const payload = {
      clientName: String(fields.get('clientName') || '').trim(),
      contactEmail: String(fields.get('contactEmail') || '').trim(),
      plan: selectedPlan,
      monthlyQuota: Number(quotaInput),
    };
    void perform<{ apiKey: string; record: ApiKeyItem }>('admin/api-keys', 'POST', payload, (res) => {
      setCreatedKey({ apiKey: res.apiKey, clientName: res.record.clientName });
      setKeyCopied(false);
      setApiKeys(rows => [res.record, ...rows]);
      setNotice('Kunci API B2B berhasil dibuat. Salin kunci sekarang.');
      form.reset();
      setSelectedPlan('UMKM_100');
      setQuotaInput('100');
    });
  }

  function handleRevokeKey(id: string) {
    void perform<{ record: ApiKeyItem }>(`admin/api-keys/${id}`, 'PATCH', { status: 'REVOKED' }, (res) => {
      setApiKeys(rows => rows.map(item => item.id === id ? res.record : item));
      setConfirmRevokeId(null);
      setNotice(`Kunci ${res.record.keyPrefix} telah dicabut.`);
    });
  }

  async function copyGeneratedKey() {
    if (!createdKey) return;
    try {
      await navigator.clipboard.writeText(createdKey.apiKey);
      setKeyCopied(true);
    } catch {
      setKeyCopied(false);
    }
  }

  if (!isAuthenticated) {
    return (
      <form method="post" className="paper-card narrow stack" onSubmit={login}>
        <h2>Masuk sebagai moderator</h2>
        <label className="field">
          Token akses moderator
          <input name="token" type="password" autoComplete="off" maxLength={8192} required />
        </label>
        <p className="muted">Gunakan token JWT admin yang diterbitkan pengelola. Token hanya disimpan dalam sesi tab ini.</p>
        {error && <p role="alert" className="note problem">{error}</p>}
        <div>
          <button className="btn" disabled={busy}>{busy ? 'Memeriksa akses…' : 'Masuk'}</button>
        </div>
      </form>
    );
  }

  const tabs: readonly [Tab, string][] = [
    ['reports', 'Antrean Laporan'],
    ['disputes', 'Antrean Sanggahan'],
    ['merchants', 'Registrasi Lencana Usaha'],
    ['metrics', 'Metrik & Audit 90 Hari'],
    ['api-keys', 'Kunci API B2B'],
  ];

  return (
    <div className="stack">
      <div className="form-actions">
        {!sessionAuthenticated && <button className="btn secondary" onClick={logout}>Keluar</button>}
        {tab !== 'merchants' && (
          <button
            className="btn secondary"
            disabled={busy || loading}
            onClick={() => { setError(''); setRefresh(n => n + 1); }}
          >
            Muat ulang data
          </button>
        )}
      </div>

      <div className="modes" role="group" aria-label="Bagian moderasi">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            disabled={busy}
            aria-pressed={tab === key}
            onClick={() => {
              setLoading(key !== 'merchants' && key !== tab);
              setTab(key);
              setError('');
              setNotice('');
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="note problem" role="alert">{error}</p>}
      {notice && <p className="note" role="status">{notice}</p>}

      {tab === 'reports' && (
        <section className="stack">
          <h2>Laporan menunggu tinjauan</h2>
          {loading ? <p role="status">Memuat antrean…</p> : !reports.length && !error ? <p>Belum ada laporan dalam antrean.</p> : reports.map(r => (
            <article key={r.id} className="paper-card stack">
              <div>
                <h3 className="mono">{r.entity.maskedDisplay || 'Identitas tersamar tidak tersedia'}</h3>
                <p>{categories[r.category] || 'Lainnya'} · {r.province || 'Provinsi tidak tercatat'} · {formatDate(r.created_at)}</p>
              </div>
              {(r.evidenceRef || r.evidenceMetadata != null) && (
                <details className="note">
                  <summary>Bukti laporan</summary>
                  {r.evidenceRef && <p className="mono">{r.evidenceRef}</p>}
                  {r.evidenceMetadata != null && <p className="mono">{typeof r.evidenceMetadata === 'string' ? r.evidenceMetadata : JSON.stringify(r.evidenceMetadata, null, 2)}</p>}
                </details>
              )}
              <form className="stack" onSubmit={e => handleReport(e, r.id)}>
                <div className="pair">
                  <label className="field">Tambahan skor jika disetujui
                    <select name="delta" defaultValue="10">{[1, 5, 10, 15, 20, 25, 30, 50, 75, 100].map(n => <option key={n} value={n}>+{n}</option>)}</select>
                  </label>
                  <label className="field">Catatan moderasi<input name="note" maxLength={500} /></label>
                </div>
                <div className="form-actions">
                  <button className="btn" value="APPROVED" disabled={busy}>Setujui laporan</button>
                  <button className="btn danger" value="REJECTED" disabled={busy}>Tolak laporan</button>
                </div>
              </form>
            </article>
          ))}
        </section>
      )}

      {tab === 'disputes' && (
        <section className="stack">
          <h2>Sanggahan terbuka</h2>
          {loading ? <p role="status">Memuat antrean…</p> : !disputes.length && !error ? <p>Belum ada sanggahan terbuka.</p> : disputes.map(d => (
            <article key={d.id} className="paper-card stack">
              <div>
                <h3 className="mono">{d.entity.maskedDisplay || 'Identitas tersamar tidak tersedia'}</h3>
                <p>{formatDate(d.created_at)}</p>
              </div>
              <p>{d.reason}</p>
              {d.evidence_ref && <p className="mono">Referensi bukti: {d.evidence_ref}</p>}
              <form className="stack" onSubmit={e => handleDispute(e, d.id)}>
                <label className="field">Catatan moderator<input name="note" maxLength={500} /></label>
                <div className="form-actions">
                  <button className="btn" value="RESOLVED_CLEARED" disabled={busy}>Terima dan koreksi</button>
                  <button className="btn danger" value="REJECTED" disabled={busy}>Tolak sanggahan</button>
                </div>
              </form>
            </article>
          ))}
        </section>
      )}

      {tab === 'merchants' && (
        <form
          className="paper-card narrow stack"
          onSubmit={e => {
            e.preventDefault();
            setMerchant('');
            const form = e.currentTarget;
            void perform<{ merchant?: { slug: string } }>('admin/merchants', 'POST', Object.fromEntries(new FormData(form)), result => {
              setMerchant(result.merchant?.slug || '');
              setNotice('Data usaha terverifikasi tersimpan.');
              form.reset();
            });
          }}
        >
          <h2>Registrasi Lencana Usaha</h2>
          <div className="pair">
            <label className="field">Alamat pendek toko<input name="slug" required pattern="[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*" maxLength={100} placeholder="kopi-bandung-official" /></label>
            <label className="field">Nama usaha<input name="businessName" required minLength={2} maxLength={255} /></label>
            <label className="field">Kategori usaha<input name="category" required maxLength={64} /></label>
            <label className="field">Kota<input name="city" required maxLength={128} /></label>
            <label className="field">Nomor WhatsApp resmi<input name="officialPhone" required maxLength={64} type="tel" /></label>
            <label className="field">Bank resmi<select name="officialBankCode" required>{banks.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
            <label className="field">Nomor rekening resmi<input name="officialBankAccount" required maxLength={64} inputMode="numeric" /></label>
            <label className="field">Tingkat verifikasi<select name="verificationLevel"><option value="PILOT">Uji coba</option><option value="VERIFIED">Terverifikasi</option></select></label>
          </div>
          <div><button className="btn" disabled={busy}>Simpan data usaha</button></div>
          {merchant && (
            <div className="note">
              <p>Tautan verifikasi yang dapat dibagikan:</p>
              <Link href={`/toko/${encodeURIComponent(merchant)}`} className="text-link mono">{origin}/toko/{merchant}</Link>
            </div>
          )}
        </form>
      )}

      {tab === 'metrics' && (
        <section className="stack">
          <h2>Metrik &amp; Audit 90 Hari</h2>
          {loading ? <p role="status">Memuat metrik operasional…</p> : !metrics ? <p>Data metrik belum tersedia.</p> : (
            <>
              <div className="kpi-grid">
                <article className="kpi-card">
                  <span className="eyebrow">Total Lookup</span>
                  <strong className="kpi-value">{metrics.lookupsTotal} <small className="kpi-sub">/ 1.000</small></strong>
                  <progress max={1000} value={Math.min(1000, metrics.lookupsTotal)} aria-label="Progres target 1.000 lookup" />
                  <span className="kpi-sub">7 hari terakhir: {metrics.lookupsLast7d}</span>
                </article>
                <article className="kpi-card">
                  <span className="eyebrow">Laporan Masuk</span>
                  <strong className="kpi-value">{metrics.reportsTotal} <small className="kpi-sub">/ 100</small></strong>
                  <progress max={100} value={Math.min(100, metrics.reportsTotal)} aria-label="Progres target 100 laporan" />
                  <span className="kpi-sub">Menunggu: {metrics.reportsPending} · Ditolak: {metrics.reportsRejected}</span>
                </article>
                <article className="kpi-card">
                  <span className="eyebrow">Lolos Moderasi</span>
                  <strong className="kpi-value">{metrics.reportsApproved} <small className="kpi-sub">/ 50</small></strong>
                  <progress max={50} value={Math.min(50, metrics.reportsApproved)} aria-label="Progres target 50 laporan disetujui" />
                  <span className="kpi-sub">Terverifikasi oleh moderator</span>
                </article>
                <article className="kpi-card">
                  <span className="eyebrow">Sanggahan Terbuka</span>
                  <strong className="kpi-value">{metrics.disputesOpen}</strong>
                  <span className="kpi-sub">Diselesaikan &amp; dikoreksi: {metrics.disputesResolvedCleared}</span>
                </article>
                <article className="kpi-card">
                  <span className="eyebrow">Merchant Terverifikasi</span>
                  <strong className="kpi-value">{metrics.merchantsActive}</strong>
                  <span className="kpi-sub">Profil Trust-Badge aktif</span>
                </article>
                <article className="kpi-card">
                  <span className="eyebrow">Kunci B2B Aktif</span>
                  <strong className="kpi-value">{metrics.b2bKeysActive}</strong>
                  <span className="kpi-sub">Lookup B2B ({metrics.billingPeriod}): {metrics.b2bLookupsThisMonth}</span>
                </article>
                <article className="kpi-card">
                  <span className="eyebrow">Cek via Bot Bulan Ini</span>
                  <strong className="kpi-value">{metrics.botStats?.totalThisMonth ?? 0}</strong>
                  <span className="kpi-sub">
                    Telegram: {metrics.botStats?.telegramThisMonth ?? 0} · WhatsApp: {metrics.botStats?.whatsappThisMonth ?? 0}
                  </span>
                  <span className="kpi-sub">Kuota tercapai: {metrics.botStats?.quotaBlockedThisMonth ?? 0}</span>
                </article>
              </div>

              {metrics.monthlyAutomation && (
                <section className="paper-card stack" aria-labelledby="monthly-automation-metrics-title">
                  <div className="form-actions" style={{ justifyContent: 'space-between' }}>
                    <div>
                      <p className="eyebrow">Otomatisasi Bulanan · GitHub Actions (0 Cron VPS)</p>
                      <h3 id="monthly-automation-metrics-title">Otomatisasi Bulanan (Tanggal 5 Tiap Bulan)</h3>
                    </div>
                    <span className="pill">
                      Provider: {metrics.monthlyAutomation.providerStatus}
                    </span>
                  </div>
                  <div className="kpi-grid">
                    <article className="kpi-card">
                      <span className="eyebrow">Eksekusi Terakhir</span>
                      <strong>
                        {metrics.monthlyAutomation.lastRunAt
                          ? formatDate(metrics.monthlyAutomation.lastRunAt)
                          : 'Belum pernah berjalan'}
                      </strong>
                      <span className="kpi-sub">Status: {metrics.monthlyAutomation.lastRunStatus}</span>
                    </article>
                    <article className="kpi-card">
                      <span className="eyebrow">Jadwal Berikutnya</span>
                      <strong>{formatDate(metrics.monthlyAutomation.nextScheduledAt)}</strong>
                      <span className="kpi-sub">{metrics.monthlyAutomation.scheduleLabel}</span>
                    </article>
                    <article className="kpi-card">
                      <span className="eyebrow">Kandidat Staging</span>
                      <strong className="kpi-value">{metrics.monthlyAutomation.stagingCandidates}</strong>
                      <span className="kpi-sub">{metrics.monthlyAutomation.stagingRows} sinyal di social_signal_staging</span>
                    </article>
                    <article className="kpi-card">
                      <span className="eyebrow">Entitas social_public_x</span>
                      <strong className="kpi-value">{metrics.monthlyAutomation.promotedActive}</strong>
                      <span className="kpi-sub">No. HP recency decay (&gt;180h): {metrics.monthlyAutomation.phonesDecayed}</span>
                    </article>
                  </div>
                </section>
              )}

              <div className="stack">
                <h3>Log Audit Moderasi Terbaru (maks. 25)</h3>
                {!metrics.recentAuditLogs.length ? <p className="muted">Belum ada catatan audit.</p> : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Waktu</th>
                          <th>Aksi</th>
                          <th>Target</th>
                          <th>Moderator</th>
                          <th>Catatan</th>
                        </tr>
                      </thead>
                      <tbody>
                        {metrics.recentAuditLogs.map(log => (
                          <tr key={log.id}>
                            <td>{formatDate(log.created_at)}</td>
                            <td className="mono"><strong>{log.action}</strong></td>
                            <td className="mono">{log.target_type}:{log.target_id}</td>
                            <td className="mono">{log.actor_id || '-'}</td>
                            <td>{summarizeAuditDetails(log.details)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'api-keys' && (
        <section className="stack">
          <h2>Kunci API B2B</h2>

          {createdKey && (
            <div className="note warning stack" role="alert">
              <p><strong>Salin sekarang — kunci ini tidak akan ditampilkan lagi</strong> ({createdKey.clientName})</p>
              <p className="mono" style={{ background: '#fffef7', padding: '.6rem .75rem', borderRadius: '.35rem', border: '1px solid #cbcdbf' }}>
                {createdKey.apiKey}
              </p>
              <div className="form-actions">
                <button type="button" className="btn" onClick={() => void copyGeneratedKey()}>
                  {keyCopied ? 'Kunci Tersalin' : 'Salin Kunci'}
                </button>
                <button type="button" className="btn secondary" onClick={() => setCreatedKey(null)}>
                  Saya sudah menyalin
                </button>
              </div>
            </div>
          )}

          <form className="paper-card narrow stack" onSubmit={handleCreateApiKey}>
            <h3>Terbitkan Kunci Pilot B2B Baru</h3>
            <div className="pair">
              <label className="field">
                Nama klien / organisasi
                <input name="clientName" required minLength={2} maxLength={255} placeholder="Contoh: Toko Nusantara" />
              </label>
              <label className="field">
                Email kontak teknis
                <input name="contactEmail" type="email" required maxLength={255} placeholder="ops@contoh.id" />
              </label>
              <label className="field">
                Paket
                <select
                  name="plan"
                  value={selectedPlan}
                  onChange={e => {
                    const nextPlan = e.target.value as ApiKeyItem['plan'];
                    setSelectedPlan(nextPlan);
                    setQuotaInput(String(planDefaults[nextPlan]));
                  }}
                >
                  <option value="PILOT">PILOT (100 cek/bln)</option>
                  <option value="UMKM_100">UMKM_100 (100 cek/bln)</option>
                  <option value="BUSINESS_500">BUSINESS_500 (500 cek/bln)</option>
                  <option value="CUSTOM">CUSTOM</option>
                </select>
              </label>
              <label className="field">
                Kuota bulanan
                <input
                  name="monthlyQuota"
                  type="number"
                  min={1}
                  max={1000000}
                  required
                  value={quotaInput}
                  onChange={e => setQuotaInput(e.target.value)}
                />
              </label>
            </div>
            <div>
              <button className="btn" disabled={busy}>Buat Kunci API</button>
            </div>
          </form>

          <div className="stack">
            <h3>Daftar Kunci API ({apiKeys.length})</h3>
            {loading ? <p role="status">Memuat kunci API…</p> : !apiKeys.length ? <p className="muted">Belum ada kunci API B2B yang diterbitkan.</p> : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Klien</th>
                      <th>Prefiks</th>
                      <th>Paket</th>
                      <th>Pemakaian Bulan Ini</th>
                      <th>Status</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {apiKeys.map(item => (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.clientName}</strong>
                          <div className="muted" style={{ fontSize: '.78rem' }}>{item.contactEmail}</div>
                        </td>
                        <td className="mono">{item.keyPrefix}…</td>
                        <td className="mono">{item.plan}</td>
                        <td>
                          <div className="bar">
                            <div className="bar-line">
                              <span>{item.usedCount} / {item.monthlyQuota}</span>
                              <span>sisa {item.remainingCount}</span>
                            </div>
                            <progress
                              max={Math.max(1, item.monthlyQuota)}
                              value={Math.min(item.monthlyQuota, item.usedCount)}
                              aria-label={`Pemakaian kuota ${item.clientName}`}
                            />
                          </div>
                        </td>
                        <td>
                          <span className="pill">{item.status === 'ACTIVE' ? 'AKTIF' : 'DICABUT'}</span>
                        </td>
                        <td>
                          {item.status === 'ACTIVE' ? (
                            confirmRevokeId === item.id ? (
                              <div className="form-actions">
                                <button type="button" className="btn danger" disabled={busy} onClick={() => handleRevokeKey(item.id)}>
                                  Konfirmasi Cabut
                                </button>
                                <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirmRevokeId(null)}>
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button type="button" className="btn danger" disabled={busy} onClick={() => setConfirmRevokeId(item.id)}>
                                Cabut Kunci
                              </button>
                            )
                          ) : (
                            <span className="muted">{item.revokedAt ? formatDate(item.revokedAt) : 'Dicabut'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function summarizeAuditDetails(details: Record<string, unknown> | null): string {
  if (!details) return '-';
  const note = details.note || details.adminNote;
  if (typeof note === 'string' && note.trim()) return note;
  const parts: string[] = [];
  if (typeof details.clientName === 'string') parts.push(details.clientName);
  if (typeof details.keyPrefix === 'string') parts.push(details.keyPrefix);
  if (typeof details.newStatus === 'string') parts.push(details.newStatus);
  if (typeof details.status === 'string') parts.push(details.status);
  return parts.length ? parts.join(' · ') : '-';
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? 'Waktu tidak tersedia'
    : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(date) + ' WIB';
}
