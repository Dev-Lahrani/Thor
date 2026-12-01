import { useCallback, useSyncExternalStore } from 'react';
import { STACK_STORAGE_KEY } from '../utils/stack';

// Tiny localStorage-backed store so the Stack page and the header badge stay
// in sync (also across tabs via the 'storage' event).
const listeners = new Set<() => void>();

function read(): string {
  try {
    return localStorage.getItem(STACK_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

let current = read();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STACK_STORAGE_KEY) {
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

export function useStackText(): [string, (next: string) => void] {
  const text = useSyncExternalStore(subscribe, () => current, () => '');
  const setText = useCallback((next: string) => {
    current = next;
    try {
      localStorage.setItem(STACK_STORAGE_KEY, next);
    } catch {
      /* storage unavailable — keep in memory for this session */
    }
    listeners.forEach(l => l());
  }, []);
  return [text, setText];
}
