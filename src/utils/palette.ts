// ============================================================
// Thor — command palette search
// Small, dependency-free fuzzy ranking for the Ctrl/⌘+K palette.
// ============================================================

export interface PaletteEntry {
  id: string;
  group: 'Pages' | 'Actions' | 'Vulnerabilities' | 'Indicators';
  label: string;
  /** Secondary text, also searched */
  hint?: string;
  /** Extra search terms not displayed */
  keywords?: string;
}

/**
 * Score how well `query` matches `text` (higher is better, 0 = no match).
 * exact > prefix > word-prefix > substring > in-order subsequence.
 */
export function fuzzyScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - Math.min(t.length - q.length, 100);
  const idx = t.indexOf(q);
  if (idx > 0 && /[^a-z0-9]/.test(t[idx - 1])) return 600 - Math.min(idx, 100);
  if (idx > 0) return 400 - Math.min(idx, 100);
  // Subsequence: every query char in order; reward tight spans
  let ti = 0;
  let first = -1;
  for (const ch of q) {
    if (ch === ' ') continue;
    ti = t.indexOf(ch, ti);
    if (ti < 0) return 0;
    if (first < 0) first = ti;
    ti++;
  }
  return Math.max(1, 200 - (ti - first) * 2);
}

/** Every whitespace-separated term must match somewhere; label matches weigh double. */
export function scoreEntry(e: PaletteEntry, query: string): number {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return 1;
  let total = 0;
  for (const term of terms) {
    const s = Math.max(fuzzyScore(e.label, term) * 2, fuzzyScore(`${e.hint ?? ''} ${e.keywords ?? ''}`, term));
    if (s === 0) return 0;
    total += s;
  }
  return total;
}

export const GROUP_ORDER: PaletteEntry['group'][] = ['Pages', 'Actions', 'Vulnerabilities', 'Indicators'];

/**
 * Rank entries; without a query show only pages and actions. Each group is
 * capped so a flood of CVE hits can't push pages off the list.
 */
export function searchPalette<T extends PaletteEntry>(entries: T[], query: string, perGroup = 8): T[] {
  const q = query.trim();
  const pool = q ? entries : entries.filter(e => e.group === 'Pages' || e.group === 'Actions');
  const scored = pool
    .map(e => ({ e, s: scoreEntry(e, q) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
  const out: T[] = [];
  for (const g of GROUP_ORDER) {
    out.push(...scored.filter(x => x.e.group === g).slice(0, perGroup).map(x => x.e));
  }
  // Within the output, the best group comes first
  if (!q) return out;
  const bestByGroup = new Map<string, number>();
  for (const x of scored) if (!bestByGroup.has(x.e.group)) bestByGroup.set(x.e.group, x.s);
  return out.sort((a, b) => (bestByGroup.get(b.group) ?? 0) - (bestByGroup.get(a.group) ?? 0) || 0);
}
