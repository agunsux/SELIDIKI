'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, errorText, prefill } from '@/lib/client';
import { disclaimer, riskNames, type Analysis, type CheckResult, type EntityInput } from '@/lib/contracts';
import { matchEntity } from '@/lib/match-entities';
import { takeQuickCheck } from '@/lib/quick-check';
import { EntityFields, emptyEntity } from './entity-fields';
import { Bar, disputeNames, levels, RiskNotice, RiskSummary, stateClass } from './risk';
import { LookupExtras } from './support-tip-banner';

const demos = [
  ['Undangan APK', 'Undangan nikah terlampir undangan.apk. Hubungi +6281100000001 bila perlu.'],
  ['Uang muka barang', 'Barang masih ada. Wajib DP dulu, tidak bisa COD. Transfer ke BCA 0000000007.'],
  ['Permintaan OTP', 'Untuk membatalkan transaksi, sebutkan kode OTP. Jangan tunggu sampai akun Anda diblokir.'],
];
const signalNames: Record<string,string> = {
  APK_MALWARE_LURE:'Lampiran APK', OTP_PIN_REQUEST:'Permintaan OTP atau PIN', PHISHING_LINK:'Tautan pengelabuan', FAKE_PRIZE:'Hadiah tidak terverifikasi',
  NON_ESCROW_DP_PRESSURE_COD_REFUSAL:'Desakan uang muka / penolakan COD', URGENCY_IMPERSONATION:'Tekanan waktu atau penyamaran',
};

export function CheckDesk({ initialQuery = '' }: { initialQuery?: string } = {}) {
  const [mode, setMode] = useState<'check'|'chat'>('check');
  const [input, setInput] = useState<EntityInput>(emptyEntity);
  const [checked, setChecked] = useState<{ result: CheckResult; input: EntityInput }>();
  const [chat, setChat] = useState('');
  const [analysis, setAnalysis] = useState<{ result: Analysis; text: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  async function runScan(text: string) {
    setBusy(true); setAnalysis(undefined); setError('');
    try { setAnalysis({ result: await api<Analysis>('scam/analyze', 'POST', { text, source: 'chat' }), text }); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    const draft = takeQuickCheck();
    if (draft) {
      if ('text' in draft) {
        setMode('chat');
        setChat(draft.text);
        if (draft.autoScan) void runScan(draft.text);
      } else {
        setMode('check');
        setInput(draft.entity);
        if (draft.autoCheck) void check(draft.entity);
      }
      return;
    }
    const q = initialQuery.trim();
    if (!q) return;
    if (/^(?:\+?62|0)\d[\d\s-]{6,16}$/.test(q)) {
      setMode('check');
      setInput({ type: 'PHONE', value: q, bankCode: 'BCA' });
    } else {
      setMode('chat');
      setChat(q);
    }
  }, [initialQuery]);
  async function check(entity: EntityInput) {
    setBusy(true); setChecked(undefined); setError(''); setCopyStatus('');
    try { setChecked({ result: await api<CheckResult>('entity/check', 'POST', entity), input: entity }); }
    catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  async function scan(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await runScan(chat);
  }
  async function copy() {
    if (!checked) return;
    const r = checked.result;
    const summary = `SELIDIKI Check — ${r.entity.maskedDisplay}\nSkor: ${r.risk.score}/100 · ${riskNames[r.risk.label]}\n${r.risk.displayMessage}\n${disclaimer}\nAjukan Sanggahan / Koreksi: ${location.origin}/sanggah`;
    try { await navigator.clipboard.writeText(summary); setCopyStatus('Ringkasan siap ditempel ke WhatsApp.'); }
    catch { setCopyStatus('Tidak dapat menyalin otomatis. Salin teks hasil secara manual.'); }
  }
  return <div className="desk">
    <section className="paper-card stack" aria-label="Alat pemeriksaan">
      <div className="modes" role="group" aria-label="Mode pemeriksaan">
        <button type="button" disabled={busy} aria-pressed={mode === 'check'} onClick={() => {setMode('check');setError('');}}>01 · Cek Nomor / Rekening</button>
        <button type="button" disabled={busy} aria-pressed={mode === 'chat'} onClick={() => {setMode('chat');setError('');}}>02 · Pindai Teks Chat</button>
      </div>
      {mode === 'check' ? <form className="stack" onSubmit={e => { e.preventDefault(); void check(input); }}>
        <h2>Cek Nomor / Rekening</h2><EntityFields input={input} change={value => { setInput(value); setChecked(undefined); }} />
        <button className="btn accent" disabled={busy}>{busy ? 'Memeriksa…' : 'Cek indikasi risiko'}</button>
      </form> : <form className="stack" onSubmit={scan}>
        <h2>Pindai Teks Chat</h2><label className="field">Isi pesan WhatsApp, Marketplace, OLX, atau SMS<textarea required rows={7} maxLength={10000} value={chat} onChange={e => {setChat(e.target.value);setAnalysis(undefined);}} placeholder="Tempel pesan di sini. Hapus OTP, PIN, dan informasi yang tidak diperlukan." /></label>
        <div className="inline" aria-label="Contoh pesan">{demos.map(([name, text]) => <button key={name} type="button" className="btn secondary" disabled={busy} onClick={() => {setChat(text);setAnalysis(undefined);}}>{name}</button>)}</div>
        <button className="btn accent" disabled={busy}>{busy ? 'Memindai…' : 'Pindai pesan'}</button>
      </form>}
      {error && <p className="note problem" role="alert">{error}</p>}
      <p className="muted text-sm">Hanya masukkan informasi yang diperlukan. Jangan kirim kode verifikasi atau kata sandi.</p>
    </section>
    {mode === 'check' && checked ? <section className={`paper-card stack result state ${stateClass(checked.result.risk.label)}`} aria-live="polite">
      <div><p className="eyebrow">Hasil pemeriksaan</p><h2 className="mono">{checked.result.entity.maskedDisplay}</h2></div>
      {checked.result.entity.type === 'BANK_ACCOUNT' && <p><span className="pill">Validasi Nama Rekening</span>{' '}{checked.result.entity.nameValidated === true ? checked.result.entity.accountHolderName : 'Nama rekening belum tervalidasi.'}</p>}
      <RiskSummary risk={checked.result.risk} />
      <LookupExtras result={checked.result} />
      <div className="stack divider"><h3>Rincian Skor</h3>{([['base','Skor dasar'],['content','Isi pesan'],['reports','Laporan'],['velocity','Lonjakan']] as const).map(([key, name]) => <Bar key={key} name={name} value={checked.result.risk.breakdown[key]} />)}</div>
      <div className="stack divider"><h3>Sinyal Lonjakan</h3><p>{checked.result.velocity.reportsLast1h} laporan · 1 jam / {checked.result.velocity.reportsLast24h} laporan · 24 jam</p><p>Tingkat: {levels[checked.result.velocity.level] || 'Belum tersedia'} · Tren: {levels[checked.result.velocity.trend] || 'Belum tersedia'}</p>
        {checked.result.velocity.isAnomalous && <p className="note warning">Aktivitas pelaporan tidak biasa. Periksa konteks sebelum mengambil keputusan.</p>}
      </div>
      <div className="stack divider"><h3>Tingkat Keyakinan</h3><Bar name={levels[checked.result.confidence.level] || 'Keyakinan'} value={Math.round(checked.result.confidence.score * 100)} />
        <p>{checked.result.confidence.factors.uniqueReporters} pelapor unik · {checked.result.confidence.factors.uniqueProvinces} provinsi</p>
        {checked.result.confidence.factors.botPenaltyApplied && <p className="note warning">Tingkat keyakinan disesuaikan karena pola pelaporan yang tidak biasa.</p>}
      </div>
      {disputeNames[checked.result.disputeStatus] && <p className="note warning"><strong>Status Sanggahan:</strong> {disputeNames[checked.result.disputeStatus]}</p>}
      <RiskNotice onCorrect={() => prefill('/sanggah', checked.input)} />
      <div className="form-actions"><Link className="btn" href="/lapor" onClick={() => prefill('/lapor', checked.input)}>Laporkan Dugaan Penipuan</Link><Link className="btn secondary" href="/sanggah" onClick={() => prefill('/sanggah', checked.input)}>Ajukan Sanggahan</Link><button className="btn secondary" onClick={copy}>Salin Ringkasan</button></div>
      <span role="status">{copyStatus}</span>
    </section> : mode === 'chat' && analysis ? <section className={`paper-card stack result state ${stateClass(analysis.result.risk.label)}`} aria-live="polite">
      <div><p className="eyebrow">Hasil pemindaian</p><h2>Indikasi dari isi pesan</h2></div><RiskSummary risk={analysis.result.risk} />
      <LookupExtras result={analysis.result} />
      <div className="divider"><h3>Tanda yang terdeteksi</h3>{analysis.result.signals.length ? <ul className="signal-list">{analysis.result.signals.map(s => <li key={s.code}><strong>{signalNames[s.code] || 'Pola mencurigakan'} · +{s.weight}</strong><p>{s.explanation}</p></li>)}</ul> : <p>Tidak ada pola yang cocok pada teks ini.</p>}</div>
      <div className="stack divider"><h3>Nomor dan rekening dalam pesan</h3>{analysis.result.extractedEntities.length ? analysis.result.extractedEntities.map((entity, i) => {
        const matched = matchEntity(analysis.text, entity);
        return <div className="inline" key={`${entity.maskedDisplay}-${i}`}><strong className="mono">{entity.maskedDisplay}</strong>{matched ? <button className="btn secondary" disabled={busy} onClick={() => {setMode('check');setInput(matched);void check(matched);}}>Cek Entitas Ini</button> : <span className="muted">Nomor tidak dapat dicocokkan. Periksa secara manual.</span>}</div>;
      }) : <p>Tidak ada nomor atau rekening yang dikenali.</p>}</div><RiskNotice />
    </section> : <aside className="paper-card stack"><p className="eyebrow">Panduan sebelum transaksi</p><h2>Jeda. Cek. Verifikasi.</h2><p>Konfirmasi identitas melalui kanal resmi. Jangan lanjutkan transfer jika ada desakan atau permintaan data rahasia.</p><Link href="/privasi" className="text-link">Cara kami menangani data Anda</Link></aside>}
  </div>;
}