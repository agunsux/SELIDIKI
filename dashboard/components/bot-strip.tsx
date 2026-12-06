type BotStripProps = {
  telegramUrl?: string;
  whatsappUrl?: string;
};

export function BotStrip({ telegramUrl, whatsappUrl }: BotStripProps) {
  if (!telegramUrl && !whatsappUrl) return null;

  return (
    <aside className="bot-strip" aria-label="Cek cepat via bot">
      <div className="bot-strip-copy">
        <p className="eyebrow">Cek Cepat via Bot</p>
        <p>Malas buka browser? Forward chat langsung ke Bot Telegram / WhatsApp SELIDIKI.</p>
      </div>
      <div className="form-actions">
        {telegramUrl && (
          <a className="btn" href={telegramUrl} target="_blank" rel="noopener noreferrer">
            Buka Bot Telegram ↗
          </a>
        )}
        {whatsappUrl && (
          <a className="btn secondary" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
            Cek Langsung via WhatsApp (Gratis) ↗
          </a>
        )}
      </div>
    </aside>
  );
}
