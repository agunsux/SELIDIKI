'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { banks } from '@/lib/contracts';
import { stageQuickCheck } from '@/lib/quick-check';

const modes = [ ['phone', 'Nomor HP'], ['bank', 'Rekening'], ['chat', 'Isi pesan'] ] as const;

export function QuickCheck() {
  const router = useRouter();
  const [mode, setMode] = useState<(typeof modes)[number][0]>('phone');
  const label = mode === 'chat' ? 'Isi pesan yang ingin diperiksa' : mode === 'bank' ? 'Nomor rekening' : 'Nomor HP atau WhatsApp';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = event.currentTarget.querySelector<HTMLInputElement | HTMLTextAreaElement>('[data-quick-value]');
    const value = field?.value.trim();
    if (!value) return;
    stageQuickCheck(mode === 'chat' ? { text: value } : { entity: mode === 'bank'
      ? { type: 'BANK_ACCOUNT', value, bankCode: event.currentTarget.querySelector('select')?.value }
      : { type: 'PHONE', value } });
    router.push('/check');
  }

  return <form className="quick-check" action="/check" onSubmit={submit}>
    <div className="quick-modes" role="group" aria-label="Jenis cek cepat">
      {modes.map(([value, name]) => <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}>{name}</button>)}
    </div>
    <div className="quick-inputs" key={mode}>
      {mode === 'bank' && <select aria-label="Bank atau dompet digital" defaultValue="BCA">
        {banks.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>}
      {mode === 'chat'
        ? <textarea data-quick-value aria-label={label} placeholder="Tempel pesan, tanpa kode OTP" rows={2} maxLength={10000} required autoComplete="off" />
        : <input data-quick-value aria-label={label} placeholder={mode === 'bank' ? 'Nomor rekening tujuan' : 'Contoh: 0812••••1234'} inputMode={mode === 'bank' ? 'numeric' : 'tel'} maxLength={64} required autoComplete="off" />}
      <button className="landing-button" type="submit">Cek sekarang <span aria-hidden>↗</span></button>
    </div>
  </form>;
}