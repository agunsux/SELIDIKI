import Link from 'next/link';
import { disclaimer, riskNames, type Risk, type RiskLabel } from '@/lib/contracts';

export const stateClass = (label: RiskLabel) => ({ BELUM_ADA_LAPORAN: '', PERLU_DIWASPADAI: 'amber', INDIKASI_RISIKO: 'orange', RISIKO_TINGGI: 'red' }[label] || '');
export const levels: Record<string, string> = { NORMAL: 'Normal', ELEVATED: 'Meningkat', HIGH: 'Tinggi', CRITICAL: 'Kritis', STABLE: 'Stabil', ACCELERATING: 'Meningkat cepat', INCREASING: 'Naik', DECREASING: 'Turun', LOW: 'Rendah', NONE: 'Belum tersedia', MEDIUM: 'Sedang', VERY_HIGH: 'Sangat tinggi' };
export const disputeNames: Record<string, string> = { OPEN: 'Sanggahan diterima dan menunggu tinjauan.', UNDER_REVIEW: 'Sanggahan sedang ditinjau.', RESOLVED_CLEARED: 'Sanggahan telah diselesaikan dan catatan dikoreksi.' };

export function Bar({ name, value }: { name: string; value: number }) {
  return (
    <div className="bar">
      <div className="bar-line"><span>{name}</span><strong>{value}</strong></div>
      <progress aria-label={name} max={100} value={Math.min(100, Math.max(0, value))} />
    </div>
  );
}

export function RiskSummary({ risk }: { risk: Risk }) {
  return (
    <div className={`stack state ${stateClass(risk.label)}`}>
      <div className="inline">
        <strong className="score">{risk.score}<small> / 100</small></strong>
        <span className="pill">{riskNames[risk.label]}</span>
      </div>
      <p>{risk.displayMessage}</p>
      {risk.label === 'BELUM_ADA_LAPORAN' && (
        <p className="note warning">
          <strong>Belum ada laporan tercatat — tetap waspada.</strong> Tidak adanya laporan bukan jaminan aman. Selalu verifikasi identitas pihak terkait melalui kanal resmi sebelum transfer.
        </p>
      )}
    </div>
  );
}

export function RiskNotice({ onCorrect }: { onCorrect?: () => void }) {
  return (
    <div className="note">
      <p>{disclaimer}</p>
      <Link className="text-link" href="/sanggah" onClick={onCorrect}>Ajukan Sanggahan / Koreksi</Link>
    </div>
  );
}
