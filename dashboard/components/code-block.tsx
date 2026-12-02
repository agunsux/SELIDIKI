'use client';

import { useState } from 'react';

export function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="code-card">
      <div className="code-head">
        <span>{label}</span>
        <button type="button" onClick={copy}>
          {copied ? 'Tersalin' : 'Salin'}
        </button>
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}
