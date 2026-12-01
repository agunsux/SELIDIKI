'use client';

import { useRouter } from 'next/navigation';
import { stageQuickCheck } from '@/lib/quick-check';

export function ModusTryButton({ sampleText, label = 'Uji Contoh Pesan Ini' }: { sampleText: string; label?: string }) {
  const router = useRouter();

  function handleClick() {
    stageQuickCheck({ text: sampleText, autoScan: true });
    router.push('/check');
  }

  return (
    <button type="button" className="btn accent" onClick={handleClick}>
      {label} ↗
    </button>
  );
}
