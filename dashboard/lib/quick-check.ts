import type { EntityInput } from './contracts';

export type QuickCheckDraft =
  | { entity: EntityInput; autoCheck?: boolean }
  | { text: string; autoScan?: boolean };
let pending: QuickCheckDraft | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;

// Same-tab handoff only. Never put raw input in links or browser storage.
export function stageQuickCheck(draft: QuickCheckDraft) {
  clearTimeout(expiry);
  pending = draft;
  expiry = setTimeout(() => { pending = undefined; }, 15_000);
}

export function takeQuickCheck() {
  clearTimeout(expiry);
  const draft = pending;
  pending = undefined;
  return draft;
}