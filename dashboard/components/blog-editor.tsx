'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { BlogArticle } from './blog-article';
import { blogCategories, categoryLabel, formatWib, valueToWib, wibToValue, type AdminList, type EditorialFields, type Status } from '@/lib/blog-contract';

const statuses: Status[] = ['draft', 'scheduled', 'published', 'archived'];
const blank: EditorialFields = { title: '', slug: '', excerpt: '', category: 'do-and-dont', audience_tag: '', target_keyword: '',
  seo_title: '', seo_description: '', content_markdown: '', status: 'draft', scheduled_at: null,
  do_items: [], dont_items: [], faq: [], author_name: 'Tim Edukasi SELIDIKI' };
type Log = { id: number; slug: string; action: string; actor: string; created_at: string };
const actionLabels: Record<string, string> = { auto_publish: 'Terbit otomatis', manual_publish: 'Terbit manual', reschedule: 'Ubah jadwal', unpublish: 'Tarik artikel' };
const report = (error: unknown) => error instanceof Error ? error.message : 'Permintaan tidak berhasil.';
async function request<T>(url: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/admin/${url}`, { method, cache: 'no-store', signal,
    ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
  if (res.status === 204) return undefined as T;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Permintaan tidak berhasil.');
  return data;
}

export function BlogLogin({ title = 'Masuk Admin Panel (admin@selidiki.id)' }: { title?: string } = {}) {
  const [error, setError] = useState('');
  const [keyError, setKeyError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setKeyError('');
    setBusy(true);
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get('email') || '').trim().toLowerCase();
    const password = String(fields.get('password') || '');
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { role?: string; message?: string; error?: string };
      if (!res.ok) {
        setError(data.message || data.error || 'Email atau kata sandi salah.');
        setBusy(false);
        return;
      }
      if (data.role !== 'admin') {
        setError('Akun ini tidak memiliki hak akses administrator.');
        setBusy(false);
        return;
      }
      const checkMe = await fetch('/api/v1/auth/me', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      if (!checkMe.ok) {
        setError('Login berhasil tetapi sesi cookie gagal disimpan di browser. Pastikan cookie diizinkan lalu coba lagi.');
        setBusy(false);
        return;
      }
      window.dispatchEvent(new Event('selidiki-auth-changed'));
      window.location.reload();
    } catch {
      setError('Koneksi terputus. Coba lagi.');
      setBusy(false);
    }
  }

  async function submitInternalKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setKeyError('');
    setBusy(true);
    const form = event.currentTarget;
    const key = new FormData(form).get('key');
    form.reset();
    try {
      await request('auth/login', 'POST', { key });
      window.location.reload();
    } catch (err) {
      setKeyError(report(err));
      setBusy(false);
    }
  }

  return (
    <div className="paper-card narrow stack">
      <form className="stack" onSubmit={submitAccount} method="post">
        <h2>{title}</h2>
        <p className="muted">Masuk menggunakan akun administrator (<code>admin@selidiki.id</code>).</p>
        <label className="field">
          Email administrator
          <input
            name="email"
            type="email"
            required
            maxLength={254}
            defaultValue="admin@selidiki.id"
            autoComplete="email"
          />
        </label>
        <label className="field">
          Kata sandi
          <input
            name="password"
            type="password"
            required
            maxLength={128}
            autoComplete="current-password"
          />
        </label>
        {error && <p role="alert" className="note problem">{error}</p>}
        <div>
          <button className="btn" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk ke Admin Panel'}</button>
        </div>
      </form>

      <details className="divider">
        <summary className="muted" style={{ cursor: 'pointer' }}>Masuk dengan Kunci Akses Internal (Legacy)</summary>
        <form className="blog-login" onSubmit={submitInternalKey} method="post" action="/api/admin/auth/login" style={{ marginTop: '.75rem' }}>
          <label>Kunci akses internal<input name="key" type="password" required maxLength={1024} autoComplete="off" /></label>
          {keyError && <p role="alert" className="note problem">{keyError}</p>}
          <button className="btn secondary" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk dengan Kunci'}</button>
        </form>
      </details>
    </div>
  );
}

const fields = [
  ['title', 'Judul', 220], ['slug', 'Slug (huruf kecil dan tanda hubung)', 130], ['excerpt', 'Ringkasan', 550],
  ['audience_tag', 'Target pembaca', 100], ['target_keyword', 'Keyword sasaran', 160], ['author_name', 'Penulis', 100],
  ['seo_title', 'Judul SEO', 140], ['seo_description', 'Deskripsi SEO', 300],
] as const;
const limit = 50;

export function BlogEditor() {
  const [data, setData] = useState<AdminList>();
  const [logs, setLogs] = useState<Log[]>([]);
  const [editor, setEditor] = useState<{ id: number | null; fields: EditorialFields }>();
  const [schedule, setSchedule] = useState<{ id: number; title: string; value: string }>();
  const [preview, setPreview] = useState(false);
  const [filters, setFilters] = useState({ status: '', category: '', q: '', offset: 0 });
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ limit: String(limit), offset: String(filters.offset) });
    for (const key of ['status', 'category', 'q'] as const) if (filters[key]) query.set(key, filters[key]);
    Promise.all([request<AdminList>(`blog?${query}`, 'GET', undefined, controller.signal),
      request<{ logs: Log[] }>('blog/logs', 'GET', undefined, controller.signal)])
      .then(([next, history]) => { setData(next); setLogs(history.logs); })
      .catch((err) => { if (!controller.signal.aborted) setError(report(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, version]);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(''); setMessage('');
    try { await work(); }
    catch (err) { setError(report(err)); }
    finally { setBusy(false); }
  }
  function refresh(notice: string) { setMessage(notice); setLoading(true); setVersion((v) => v + 1); }
  function edit(id: number, showPreview: boolean) {
    return run(async () => { const post = await request<EditorialFields>(`blog/${id}`); setSchedule(undefined); setEditor({ id, fields: post }); setPreview(showPreview); });
  }
  function update<K extends keyof EditorialFields>(key: K, value: EditorialFields[K]) {
    setEditor((old) => old && ({ ...old, fields: { ...old.fields, [key]: value } }));
  }
  function change(path: string, method: string, body: unknown, notice: string) {
    return run(async () => {
      await request(path, method, body);
      if (method === 'DELETE' && data?.posts.length === 1 && filters.offset) setFilters({ ...filters, offset: filters.offset - limit });
      setEditor(undefined); setSchedule(undefined); refresh(notice);
    });
  }
  const locked = busy || loading;
  return <div className="editor-shell">
    <div className="blog-actions">
      <button className="btn" disabled={busy} onClick={() => { setSchedule(undefined); setEditor({ id: null, fields: blank }); setPreview(false); }}>Artikel baru</button>
      <button disabled={busy} onClick={() => run(async () => {
        const result = await request<{ publishedCount: number }>('blog/publish-due', 'POST'); refresh(`${result.publishedCount} artikel jatuh tempo diterbitkan.`);
      })}>Jalankan cek jadwal sekarang</button>
      <button disabled={busy} onClick={() => run(async () => { await request('auth/logout', 'POST'); window.location.reload(); })}>Keluar</button>
    </div>
    {error && <p role="alert" className="editor-error">{error} <button onClick={() => window.location.reload()}>Muat ulang</button></p>}
    <p role="status" aria-live="polite">{message || (loading ? 'Memuat jadwal…' : '')}</p>
    {data && <div className="blog-stats" aria-label="Ringkasan artikel">{([
      ['Total artikel', 'total'], ['Sudah terbit', 'published'], ['Terjadwal', 'scheduled'], ['Draft', 'draft'],
    ] as const).map(([label, key]) => <div key={key}><strong>{data.counts[key]}</strong><span>{label}</span></div>)}
      <div><span>Jadwal berikutnya</span><b>{data.nextScheduled ? formatWib(data.nextScheduled.scheduled_at) : 'Belum ada'}</b>{data.nextScheduled && <span>{data.nextScheduled.title}</span>}</div>
    </div>}
    <form className="blog-toolbar" onSubmit={(event) => {
      event.preventDefault(); const values = new FormData(event.currentTarget); setLoading(true);
      setFilters({ q: String(values.get('q')).trim(), status: String(values.get('status')), category: String(values.get('category')), offset: 0 });
    }}>
      <label>Cari judul atau keyword<input type="search" name="q" maxLength={160} /></label>
      <label>Status<select name="status"><option value="">Semua status</option>{statuses.map((status) => <option key={status} value={status}>{status.toUpperCase()}</option>)}</select></label>
      <label>Kategori<select name="category"><option value="">Semua kategori</option>{Object.entries(blogCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <button disabled={busy}>Saring jadwal</button>
    </form>
    <h2>Kalender terbit</h2>
    {data && <div className="editor-table" tabIndex={0} aria-label="Tabel jadwal, dapat digulir"><table><thead><tr><th>No.</th><th>Artikel</th><th>Status</th><th>Jadwal / terbit (WIB)</th><th>Aksi</th></tr></thead>
      <tbody>{data.posts.map((post, idx) => <tr key={post.id}><td>{filters.offset + idx + 1}</td><td><strong>{post.title}</strong><small>{categoryLabel(post.category)} · {post.target_keyword}</small></td>
        <td><span className={`editor-badge ${post.status}`}>{post.status.toUpperCase()}</span></td><td>{formatWib(post.status === 'published' ? post.published_at : post.scheduled_at)}</td>
        <td><div className="blog-actions">
          <button disabled={locked} onClick={() => edit(post.id, false)}>Edit</button><button disabled={locked} onClick={() => edit(post.id, true)}>Preview</button>
          {post.status !== 'published' && <button disabled={locked} onClick={() => { if (confirm('Terbitkan artikel ini sekarang?')) void change(`blog/${post.id}/publish-now`, 'POST', undefined, 'Artikel diterbitkan.'); }}>Terbitkan sekarang</button>}
          <button disabled={locked} onClick={() => { setEditor(undefined); setSchedule({ id: post.id, title: post.title, value: post.scheduled_at ? valueToWib(post.scheduled_at) : '' }); }}>Ubah jadwal</button>
          {post.status !== 'draft' && <button disabled={locked} onClick={() => { if (confirm('Tarik artikel ini ke draft?')) void change(`blog/${post.id}/unpublish`, 'POST', { status: 'draft', scheduled_at: null }, 'Artikel dipindah ke draft.'); }}>Tarik ke draft</button>}
          <button disabled={locked} onClick={() => { if (confirm(`Hapus permanen “${post.title}”?`)) void change(`blog/${post.id}`, 'DELETE', undefined, 'Artikel dihapus.'); }}>Hapus</button>
        </div></td></tr>)}</tbody></table>{!data.posts.length && <p>Tidak ada artikel yang cocok.</p>}</div>}
    <div className="blog-actions">{filters.offset > 0 && <button disabled={locked} onClick={() => { setLoading(true); setFilters({ ...filters, offset: filters.offset - limit }); }}>← Sebelumnya</button>}
      {data?.hasMore && <button disabled={locked} onClick={() => { setLoading(true); setFilters({ ...filters, offset: filters.offset + limit }); }}>Berikutnya →</button>}</div>
    {schedule && <form className="editor-form" onSubmit={(event) => {
      event.preventDefault(); const scheduled_at = wibToValue(schedule.value);
      if (!scheduled_at || Date.parse(scheduled_at) <= Date.now()) { setError('Pilih jadwal yang masih akan datang.'); return; }
      void change(`blog/${schedule.id}`, 'PUT', { status: 'scheduled', scheduled_at }, 'Jadwal disimpan.');
    }}><h2>Ubah jadwal</h2><p>{schedule.title}</p><label>Tanggal dan jam WIB<input required type="datetime-local" value={schedule.value}
      onChange={(event) => setSchedule({ ...schedule, value: event.target.value })} /></label>
      <div className="blog-actions"><button className="btn" disabled={busy}>Simpan jadwal</button><button type="button" onClick={() => setSchedule(undefined)}>Batal</button></div>
    </form>}
    {editor && <section className="editor-form"><h2>{editor.id ? 'Editor artikel' : 'Artikel baru'}</h2>
      <div className="blog-actions"><button aria-pressed={!preview} onClick={() => setPreview(false)}>Tulis</button><button aria-pressed={preview} onClick={() => setPreview(true)}>Live preview</button>
        <button onClick={() => setEditor(undefined)}>Tutup</button></div>
      {preview ? <BlogArticle post={editor.fields} /> : <form onSubmit={(event) => {
        event.preventDefault();
        const { do_items, dont_items } = editor.fields;
        void change(editor.id ? `blog/${editor.id}` : 'blog', editor.id ? 'PUT' : 'POST', {
          ...editor.fields, do_items: do_items.filter((item) => item.trim()), dont_items: dont_items.filter((item) => item.trim()),
        }, 'Artikel disimpan.');
      }}>
        <div className="editor-fields">{fields.map(([key, label, max]) => <label key={key}>{label}<input required maxLength={max} value={editor.fields[key]} onChange={(event) => update(key, event.target.value)} /></label>)}
          <label>Kategori<input required list="editor-categories" maxLength={70} value={editor.fields.category} onChange={(event) => update('category', event.target.value)} /></label>
          <datalist id="editor-categories">{Object.entries(blogCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</datalist>
          <label>Status<select value={editor.fields.status} onChange={(event) => update('status', event.target.value as Status)}>{statuses.map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}</select></label>
          <label>Tanggal dan jam WIB<input type="datetime-local" required={editor.fields.status === 'scheduled'} value={editor.fields.scheduled_at ? valueToWib(editor.fields.scheduled_at) : ''}
            onChange={(event) => update('scheduled_at', wibToValue(event.target.value))} /></label>
        </div>
        <label>Isi Markdown<textarea rows={15} required maxLength={30000} value={editor.fields.content_markdown} onChange={(event) => update('content_markdown', event.target.value)} /></label>
        <p><small>Format didukung: judul ##, daftar, kutipan, teks tebal, kode, dan tautan HTTPS. HTML ditampilkan sebagai teks.</small></p>
        <div className="editor-fields">{(['do_items', 'dont_items'] as const).map((key) => <label key={key}>{key === 'do_items' ? 'DO' : 'DON’T'} (satu poin per baris)
          <textarea key={`${editor.id}-${key}`} rows={6} defaultValue={editor.fields[key].join('\n')}
            onChange={(event) => update(key, event.target.value.split('\n'))} /></label>)}</div>
        <fieldset><legend>FAQ</legend>{editor.fields.faq.map((item, i) => <div className="editor-fields" key={i}>
          <label>Pertanyaan {i + 1}<input required maxLength={250} value={item.question} onChange={(event) => update('faq', editor.fields.faq.map((entry, idx) => idx === i ? { ...entry, question: event.target.value } : entry))} /></label>
          <label>Jawaban {i + 1}<textarea required maxLength={900} value={item.answer} onChange={(event) => update('faq', editor.fields.faq.map((entry, idx) => idx === i ? { ...entry, answer: event.target.value } : entry))} /></label>
          <button type="button" onClick={() => update('faq', editor.fields.faq.filter((_, idx) => idx !== i))}>Hapus FAQ {i + 1}</button></div>)}
          <button type="button" disabled={editor.fields.faq.length >= 12} onClick={() => update('faq', [...editor.fields.faq, { question: '', answer: '' }])}>Tambah FAQ</button>
        </fieldset>
        {error && <p role="alert" className="editor-error">{error}</p>}
        <button className="btn" disabled={busy}>Simpan artikel</button>
      </form>}
    </section>}
    <section><h2>Riwayat penerbitan</h2>{!logs.length ? <p>Belum ada tindakan tercatat.</p> : <ol className="editor-history">{logs.map((log) => <li key={log.id}>
      <strong>{actionLabels[log.action] || log.action}</strong> · {formatWib(log.created_at)} · {log.actor}<small>{log.slug}</small></li>)}</ol>}</section>
  </div>;
}