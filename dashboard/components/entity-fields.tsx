import { banks, type EntityInput } from '@/lib/contracts';

export const emptyEntity: EntityInput = { type: 'PHONE', value: '' };
export function EntityFields({ input, change }: { input: EntityInput; change: (next: EntityInput) => void }) {
  return <div className="stack">
    <div className="modes" role="group" aria-label="Jenis entitas">
      <button type="button" aria-pressed={input.type === 'PHONE'} onClick={() => input.type !== 'PHONE' && change(emptyEntity)}>Nomor HP / WA</button>
      <button type="button" aria-pressed={input.type === 'BANK_ACCOUNT'} onClick={() => input.type !== 'BANK_ACCOUNT' && change({ type: 'BANK_ACCOUNT', value: '', bankCode: 'BCA' })}>Rekening Bank / E-Wallet</button>
    </div>
    {input.type === 'BANK_ACCOUNT' && <label className="field">Bank atau dompet digital<select required value={input.bankCode || ''} onChange={e => change({ ...input, bankCode: e.target.value })}>
      <option value="" disabled>Pilih bank</option>{banks.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      {input.bankCode && !banks.some(([code]) => code === input.bankCode) && <option value={input.bankCode}>{input.bankCode}</option>}
    </select></label>}
    <label className="field">{input.type === 'PHONE' ? 'Nomor HP atau WhatsApp' : 'Nomor rekening atau dompet digital'}
      <input required type="text" inputMode={input.type === 'PHONE' ? 'tel' : 'numeric'} autoComplete="off" maxLength={64} placeholder={input.type === 'PHONE' ? 'Contoh: +62811••••0001' : 'Masukkan nomor rekening'} value={input.value} onChange={e => change({ ...input, value: e.target.value })} />
    </label>
  </div>;
}