'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  filterBanks,
  loadBankDirectory,
  POPULAR_BANK_OPTIONS,
  type BankOption,
} from '@/lib/banks-client';

const QUICK_CHIPS = ['BCA', 'BRI', 'MANDIRI', 'BNI', 'BSI', 'SEABANK', 'JAGO', 'GOPAY', 'DANA', 'OVO'];

type BankPickerProps = {
  value: string;
  onChange: (bankCode: string) => void;
  idPrefix?: string;
};

export function BankPicker({ value, onChange, idPrefix = 'bank-picker' }: BankPickerProps) {
  const [options, setOptions] = useState<BankOption[]>(POPULAR_BANK_OPTIONS);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    void loadBankDirectory().then((list) => {
      if (active && list.length > 0) setOptions(list);
    });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => filterBanks(options, search), [options, search]);
  const popularFiltered = useMemo(() => filtered.filter((item) => item.popular), [filtered]);
  const otherFiltered = useMemo(() => filtered.filter((item) => !item.popular), [filtered]);
  const selectedExists = filtered.some((item) => item.code === value);
  const selectedMeta = options.find((item) => item.code === value);

  return (
    <div className="bank-picker-wrap">
      <div className="bank-quick-chips" role="group" aria-label="Pilih cepat bank atau e-wallet populer">
        {QUICK_CHIPS.map((code) => {
          const item = POPULAR_BANK_OPTIONS.find((p) => p.code === code);
          if (!item) return null;
          return (
            <button
              key={code}
              type="button"
              className={`bank-chip${value === code ? ' is-selected' : ''}`}
              aria-pressed={value === code}
              onClick={() => onChange(code)}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="bank-picker-controls">
        <label className="field" htmlFor={`${idPrefix}-search`}>
          Cari Nama Bank ({options.length} bank &amp; e-wallet)
          <input
            id={`${idPrefix}-search`}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ketik nama bank, kode (014), atau BIC…"
            autoComplete="off"
            maxLength={60}
          />
        </label>

        <label className="field" htmlFor={`${idPrefix}-select`}>
          Bank / E-Wallet Tujuan
          <select
            id={`${idPrefix}-select`}
            required
            value={value}
            onChange={(e) => onChange(e.target.value)}
          >
            {!selectedExists && value && (
              <option value={value}>{selectedMeta ? `${selectedMeta.label} — ${selectedMeta.fullName}` : value}</option>
            )}
            {popularFiltered.length > 0 && (
              <optgroup label="Populer (Bank Utama &amp; E-Wallet VA)">
                {popularFiltered.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label} — {item.fullName}
                  </option>
                ))}
              </optgroup>
            )}
            {otherFiltered.length > 0 && (
              <optgroup label={`Direktori Bank Indonesia (${otherFiltered.length})`}>
                {otherFiltered.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label} — {item.fullName}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      </div>
    </div>
  );
}
