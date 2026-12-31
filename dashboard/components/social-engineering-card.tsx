import Link from 'next/link';
import type { OfficialEscalationLink, SocialEngineeringTactic } from '@/lib/contracts';

type Props = {
  tactics?: SocialEngineeringTactic[];
  nextSteps?: string[];
  officialEscalationLinks?: OfficialEscalationLink[];
  showDisputeLink?: boolean;
};

export function SocialEngineeringCard({
  tactics = [],
  nextSteps = [],
  officialEscalationLinks = [],
  showDisputeLink = false,
}: Props) {
  if (!tactics.length && !nextSteps.length && !officialEscalationLinks.length) {
    return null;
  }

  return (
    <div className="stack divider">
      {tactics.length > 0 && (
        <section className="stack" aria-label="Taktik rekayasa sosial yang terdeteksi">
          <h3>Taktik yang Terdeteksi ({tactics.length})</h3>
          <ul className="signal-list">
            {tactics.map((tactic) => (
              <li key={tactic.code}>
                <strong>{tactic.label}</strong>
                <p>{tactic.explanation}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {nextSteps.length > 0 && (
        <section className="note stack" aria-label="Saran langkah berikutnya">
          <strong>Saran Langkah Berikutnya</strong>
          <ol style={{ margin: 0, paddingLeft: '1.25rem', display: 'grid', gap: '0.4rem' }}>
            {nextSteps.map((step, idx) => (
              <li key={`${idx}-${step.slice(0, 12)}`}>{step}</li>
            ))}
          </ol>

          {officialEscalationLinks.length > 0 && (
            <div className="form-actions" style={{ marginTop: '0.5rem' }}>
              {officialEscalationLinks.map((link) => (
                <a
                  key={link.id}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn secondary"
                  title={link.description}
                >
                  {link.label} ↗
                </a>
              ))}
            </div>
          )}

          {showDisputeLink && (
            <p className="text-sm muted" style={{ margin: 0 }}>
              Informasi tidak sesuai?{' '}
              <Link href="/sanggah" className="text-link">
                Ajukan Sanggahan / Koreksi
              </Link>
            </p>
          )}
        </section>
      )}
    </div>
  );
}
