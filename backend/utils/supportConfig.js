const DEFAULT_LABEL = 'Traktir Kopi / Dukung Server SELIDIKI';

function getSupportConfig(env = process.env) {
  const label = env.SELIDIKI_SUPPORT_LABEL?.trim().replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 120) || DEFAULT_LABEL;
  const value = env.SELIDIKI_SUPPORT_URL?.trim() || '';
  if (/^https:\/\/[^/\s\\]/i.test(value) && !/[\s\\\u0000-\u001f\u007f]/.test(value) && value.length <= 2048) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) {
        return { enabled: true, url: url.href, label };
      }
    } catch { /* Optional link; fail closed. */ }
  }
  return { enabled: false, url: null, label };
}

function supportFooter(level) {
  const support = getSupportConfig();
  return support.enabled && ['HIGH', 'CRITICAL', 'RISIKO_TINGGI'].includes(level)
    ? [`Merasa terbantu? Dukung server SELIDIKI: ${support.url}`] : [];
}

module.exports = { getSupportConfig, supportFooter };