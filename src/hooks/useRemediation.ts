import { useCallback, useSyncExternalStore } from 'react';
import { parseRemediation, REMEDIATION_KEY, updateRemediation, type RemediationEntry, type RemediationStore } from '../utils/remediation';

// localStorage-backed store shared by the Priority page, header badge and
// Brief (and kept in sync across tabs via the 'storage' event).
const listeners = new Set<() => void>();

function read(): RemediationStore {
  try {
    return parseRemediation(localStorage.getItem(REMEDIATION_KEY));
  } catch {
    return {};
  }
}

let current = read();
const EMPTY: RemediationStore = {};

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === REMEDIATION_KEY) {
      current = read();
      cb();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

/** Re-read from storage (after a workspace import) and notify subscribers. */
export function reloadRemediation(): void {
  current = read();
  listeners.forEach(l => l());
}

export function useRemediation(): [
  RemediationStore,
  (id: string, patch: Partial<Pick<RemediationEntry, 'status' | 'note'>>) => void,
] {
  const store = useSyncExternalStore(subscribe, () => current, () => EMPTY);
  const update = useCallback((id: string, patch: Partial<Pick<RemediationEntry, 'status' | 'note'>>) => {
    current = updateRemediation(current, id, patch);
    try {
      localStorage.setItem(REMEDIATION_KEY, JSON.stringify(current));
    } catch {
      /* storage unavailable — keep in memory */
    }
    listeners.forEach(l => l());
  }, []);
  return [store, update];
}
