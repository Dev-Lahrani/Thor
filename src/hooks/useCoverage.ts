import { useCallback, useSyncExternalStore } from 'react';
import { COVERAGE_KEY, parseCoverage, toggleCoverage } from '../utils/coverage';

// Same tiny localStorage store pattern as useStack / useRemediation
const listeners = new Set<() => void>();

function read(): string[] {
  try {
    return parseCoverage(localStorage.getItem(COVERAGE_KEY));
  } catch {
    return [];
  }
}

let current = read();
const EMPTY: string[] = [];

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === COVERAGE_KEY) {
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

export function useCoverage(): [string[], (techniqueId: string) => void] {
  const covered = useSyncExternalStore(subscribe, () => current, () => EMPTY);
  const toggle = useCallback((id: string) => {
    current = toggleCoverage(current, id);
    try {
      localStorage.setItem(COVERAGE_KEY, JSON.stringify(current));
    } catch {
      /* storage unavailable — keep in memory */
    }
    listeners.forEach(l => l());
  }, []);
  return [covered, toggle];
}
