'use client';

import { useEffect, useState } from 'react';

type ManagedUser = {
  id: number;
  email: string;
  full_name: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
};

type Summary = {
  total: number;
  admins: number;
  users: number;
  active: number;
  suspended: number;
};

function formatDateWib(value: string | null) {
  if (!value) return 'Belum pernah';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return 'Tidak tercatat';
  return (
    new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(date) + ' WIB'
  );
}

export function AdminUsersPanel({ currentAdminEmail }: { currentAdminEmail?: string }) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    admins: 0,
    users: 0,
    active: 0,
    suspended: 0,
  });
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const query = new URLSearchParams();
    if (search.trim()) query.set('q', search.trim());
    if (roleFilter) query.set('role', roleFilter);
    if (statusFilter) query.set('status', statusFilter);

    fetch(`/api/admin/users${query.size ? `?${query}` : ''}`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal memuat daftar pengguna.');
        if (!controller.signal.aborted) {
          setUsers(Array.isArray(data.users) ? data.users : []);
          if (data.summary) setSummary(data.summary);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Gagal memuat daftar pengguna.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [search, roleFilter, statusFilter, reloadTick]);

  async function updateUser(target: ManagedUser, patch: { status?: 'active' | 'suspended'; role?: 'user' | 'admin' }) {
    setBusyId(target.id);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as { user?: ManagedUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Gagal memperbarui akun pengguna.');
      }
      setNotice(`Akun ${data.user.email} berhasil diperbarui.`);
      setReloadTick((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui akun pengguna.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="paper-card stack" aria-labelledby="admin-users-heading">
      <div className="form-actions" style={{ justifyContent: 'space-between' }}>
        <div>
          <p className="eyebrow">Manajemen Pengguna &amp; Peran</p>
          <h2 id="admin-users-heading">Daftar Pengguna Terdaftar</h2>
        </div>
        <button
          type="button"
          className="btn secondary"
          disabled={loading}
          onClick={() => setReloadTick((n) => n + 1)}
        >
          Muat Ulang Pengguna
        </button>
      </div>

      <div className="kpi-grid">
        <article className="kpi-card">
          <span className="eyebrow">Total Akun</span>
          <strong className="kpi-value">{summary.total}</strong>
          <span className="kpi-sub">Terdaftar di SQLite</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Administrator</span>
          <strong className="kpi-value">{summary.admins}</strong>
          <span className="kpi-sub">Termasuk admin@selidiki.id</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Pengguna Aktif</span>
          <strong className="kpi-value">{summary.active}</strong>
          <span className="kpi-sub">Pengguna biasa: {summary.users}</span>
        </article>
        <article className="kpi-card">
          <span className="eyebrow">Ditangguhkan</span>
          <strong className="kpi-value">{summary.suspended}</strong>
          <span className="kpi-sub">Sesi otomatis dicabut</span>
        </article>
      </div>

      <div className="pair">
        <label className="field">
          Cari nama atau email
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari email atau nama…"
            maxLength={120}
          />
        </label>
        <div className="pair">
          <label className="field">
            Filter peran
            <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="">Semua peran</option>
              <option value="admin">Admin</option>
              <option value="user">Pengguna</option>
            </select>
          </label>
          <label className="field">
            Filter status
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Semua status</option>
              <option value="active">Aktif</option>
              <option value="suspended">Ditangguhkan</option>
            </select>
          </label>
        </div>
      </div>

      {error && (
        <p role="alert" className="note problem">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="note">
          {notice}
        </p>
      )}

      {loading ? (
        <p role="status">Memuat daftar pengguna…</p>
      ) : !users.length ? (
        <p className="muted">Belum ada pengguna yang cocok dengan filter.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Pengguna</th>
                <th>Peran</th>
                <th>Status</th>
                <th>Tanggal Daftar</th>
                <th>Login Terakhir</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {users.map((item) => {
                const isPrimaryAdmin = item.email === 'admin@selidiki.id';
                const isSelf = Boolean(currentAdminEmail && item.email === currentAdminEmail);
                const disabled = busyId === item.id || isPrimaryAdmin || isSelf;
                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.full_name}</strong>
                      <div className="mono muted" style={{ fontSize: '.8rem' }}>
                        {item.email}
                      </div>
                    </td>
                    <td>
                      <span className="pill">{item.role === 'admin' ? 'ADMIN' : 'USER'}</span>
                      {isPrimaryAdmin && (
                        <span className="pill" style={{ marginLeft: '.35rem' }}>
                          UTAMA
                        </span>
                      )}
                    </td>
                    <td>
                      <span className={`pill ${item.status === 'suspended' ? 'state red' : ''}`}>
                        {item.status === 'active' ? 'AKTIF' : 'DITANGGUHKAN'}
                      </span>
                    </td>
                    <td>{formatDateWib(item.created_at)}</td>
                    <td>{formatDateWib(item.last_login_at)}</td>
                    <td>
                      {isPrimaryAdmin ? (
                        <span className="muted">Dilindungi</span>
                      ) : (
                        <div className="form-actions">
                          <button
                            type="button"
                            className={`btn ${item.status === 'active' ? 'danger' : 'secondary'}`}
                            disabled={disabled}
                            onClick={() =>
                              void updateUser(item, {
                                status: item.status === 'active' ? 'suspended' : 'active',
                              })
                            }
                          >
                            {item.status === 'active' ? 'Tangguhkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            className="btn secondary"
                            disabled={disabled}
                            onClick={() =>
                              void updateUser(item, {
                                role: item.role === 'admin' ? 'user' : 'admin',
                              })
                            }
                          >
                            {item.role === 'admin' ? 'Jadikan User' : 'Jadikan Admin'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
