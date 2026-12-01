// ============================================================
// Thor — "since your last visit"
// Remember which KEV / CVE / C2 ids (and the pressure score) were seen on the
// previous visit so the Brief can show exactly what changed. Stored per
// browser in localStorage; only ids, never feed content.
// ============================================================

export const SNAPSHOT_KEY = 'thor_seen_v2';

/**
 * A new "visit" starts after this much inactivity. Reloading the page a minute
 * later keeps comparing against the real previous visit instead of against a
 * snapshot taken seconds ago.
 */
export const VISIT_GAP_MS = 30 * 60 * 1000;

interface SnapshotStore {
  current: Snapshot;
  previous?: Snapshot;
}

export interface Snapshot {
  at: string; // ISO time of the visit
  kev: string[];
  cves: string[];
  c2: string[];
  score?: number;
}

export interface SnapshotDiff {
  since: string | null;
  newKev: string[];
  newCves: string[];
  newC2: string[];
  goneC2: string[];
  scoreDelta: number | null;
}

// Bounded: a snapshot holds ids from one refresh (KEV ≤ ~20k, CVEs, C2 IPs)
const MAX_SNAPSHOT_IDS = 50_000;

function isStringArray(x: unknown): x is string[] {
  return Array.isArray(x) && x.length <= MAX_SNAPSHOT_IDS && x.every(v => typeof v === 'string' && v.length <= 64);
}

export function parseSnapshot(raw: string | null): Snapshot | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as Partial<Snapshot>;
    if (typeof s.at !== 'string' || !isStringArray(s.kev) || !isStringArray(s.cves) || !isStringArray(s.c2)) return null;
    return { at: s.at, kev: s.kev, cves: s.cves, c2: s.c2, score: typeof s.score === 'number' ? s.score : undefined };
  } catch {
    return null;
  }
}

export function diffSnapshot(prev: Snapshot | null, current: Snapshot): SnapshotDiff {
  if (!prev) {
    return { since: null, newKev: [], newCves: [], newC2: [], goneC2: [], scoreDelta: null };
  }
  const minus = (a: string[], b: string[]) => {
    const set = new Set(b);
    return a.filter(x => !set.has(x));
  };
  return {
    since: prev.at,
    newKev: minus(current.kev, prev.kev),
    newCves: minus(current.cves, prev.cves),
    newC2: minus(current.c2, prev.c2),
    goneC2: minus(prev.c2, current.c2),
    scoreDelta: prev.score !== undefined && current.score !== undefined ? current.score - prev.score : null,
  };
}

function parseStore(raw: string | null): SnapshotStore | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { current?: unknown; previous?: unknown };
    const current = parseSnapshot(JSON.stringify(o.current ?? null));
    if (!current) return null;
    const previous = o.previous ? parseSnapshot(JSON.stringify(o.previous)) ?? undefined : undefined;
    return { current, previous };
  } catch {
    return null;
  }
}

/**
 * Pick the snapshot to compare against: the last stored one if it is from an
 * earlier visit (older than VISIT_GAP_MS), otherwise the one before it.
 */
export function pickBaseline(store: SnapshotStore | null, now: number): Snapshot | null {
  if (!store) return null;
  if (now - Date.parse(store.current.at) >= VISIT_GAP_MS) return store.current;
  return store.previous ?? null;
}

// The baseline is chosen once, at first use — before this session's first
// refresh overwrites storage — so it stays fixed for the whole session.
let baseline: Snapshot | null | undefined;

export function sessionBaseline(now: number = Date.now()): Snapshot | null {
  if (baseline === undefined) {
    try {
      baseline = pickBaseline(parseStore(localStorage.getItem(SNAPSHOT_KEY)), now);
    } catch {
      baseline = null;
    }
  }
  return baseline;
}

export function saveSnapshot(s: Snapshot): void {
  const prev = sessionBaseline(); // capture the old value first
  const store: SnapshotStore = { current: s, previous: prev ?? undefined };
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable */
  }
}

/** Test helper */
export function _resetBaseline(): void {
  baseline = undefined;
}
