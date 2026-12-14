'use client';

import type { MaskedHistoryItem, QuickCheckMode } from '@/lib/pwa-install';
import { riskNames, type RiskLabel } from '@/lib/contracts';

const MODE_LABELS: Record<QuickCheckMode, string> = {
  auto: 'Auto',
  rekening: 'Rekening',
  phone: 'No. HP',
  url: 'Link',
};

type RecentChecksProps = {
  items: MaskedHistoryItem[];
  onClear: () => void;
  onSelectMode?: (mode: QuickCheckMode, bankCode?: string) => void;
};

export function RecentChecks({ items, onClear, onSelectMode }: RecentChecksProps) {
  if (!items.length) return null;

  return (
    <section className="recent-checks-box" aria-label="Riwayat cek lokal perangkat">
      <div className="recent-checks-head">
        <span className="eyebrow">Riwayat Cek Lokal (Termasking · Hanya di Perangkat Ini)</span>
        <button type="button" className="recent-clear-btn" onClick={onClear}>
          Hapus Riwayat
        </button>
      </div>
      <ul className="recent-checks-list">
        {items.map((item) => {
          const labelText =
            riskNames[item.riskLabel as RiskLabel] || item.riskLabel;
          return (
            <li key={item.id} className="recent-check-item">
              <button
                type="button"
                className="recent-check-chip"
                onClick={() => onSelectMode?.(item.mode, item.bankCode)}
                title="Ketuk untuk membuka mode cek yang sama (nomor mentah tidak disimpan demi privasi)"
              >
                <span className="recent-mode-tag">{MODE_LABELS[item.mode] || 'Cek'}</span>
                <strong className="mono">{item.maskedDisplay}</strong>
                <span className="recent-score-pill">
                  {item.riskScore}/100 · {labelText}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
