// ============================================================
// Thor — keyboard shortcuts
// Key → action table plus a pure resolver (unit-tested) used by
// useKeyboardShortcuts. Single keys (plus Ctrl/⌘+K), ignored while typing.
// ============================================================

export type ShortcutAction =
  | { type: 'navigate'; to: string }
  | { type: 'refresh' }
  | { type: 'focus-search' }
  | { type: 'export' }
  | { type: 'settings' }
  | { type: 'help' }
  | { type: 'palette' }
  | { type: 'close' };

export interface ShortcutDef {
  keys: string[];
  label: string;
  action: ShortcutAction;
}

export const SHORTCUTS: ShortcutDef[] = [
  { keys: ['1'], label: 'Map', action: { type: 'navigate', to: '/' } },
  { keys: ['2'], label: 'Vulnerabilities', action: { type: 'navigate', to: '/vulnerabilities' } },
  { keys: ['3'], label: 'Threat intel', action: { type: 'navigate', to: '/threat-intel' } },
  { keys: ['4'], label: 'Breaches', action: { type: 'navigate', to: '/breaches' } },
  { keys: ['5'], label: 'Triage (paste & match)', action: { type: 'navigate', to: '/triage' } },
  { keys: ['6'], label: 'Stack watch', action: { type: 'navigate', to: '/stack' } },
  { keys: ['7'], label: 'Brief (pressure index & SITREP)', action: { type: 'navigate', to: '/brief' } },
  { keys: ['8'], label: 'Priority (SSVC decisions)', action: { type: 'navigate', to: '/priority' } },
  { keys: ['9'], label: 'Vendors (exploitation scorecards)', action: { type: 'navigate', to: '/vendors' } },
  { keys: ['Ctrl+K'], label: 'Command palette — search everything', action: { type: 'palette' } },
  { keys: ['/'], label: 'Focus search / filter', action: { type: 'focus-search' } },
  { keys: ['r'], label: 'Refresh feeds', action: { type: 'refresh' } },
  { keys: ['e'], label: 'Export', action: { type: 'export' } },
  { keys: [','], label: 'Settings', action: { type: 'settings' } },
  { keys: ['?'], label: 'Show shortcuts', action: { type: 'help' } },
  { keys: ['Escape'], label: 'Close dialog / clear selection', action: { type: 'close' } },
];

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  /** Tag name of the focused element, e.g. INPUT */
  targetTag?: string;
  targetEditable?: boolean;
}

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function resolveShortcut(e: KeyLike): ShortcutAction | null {
  // The one chord: Ctrl/⌘+K opens the palette, even from inside a text field
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') return { type: 'palette' };
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const typing = e.targetEditable || (e.targetTag !== undefined && TYPING_TAGS.has(e.targetTag.toUpperCase()));
  // While typing, only Escape is honoured (to back out of the field/dialog)
  if (typing && e.key !== 'Escape') return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const def = SHORTCUTS.find(s => s.keys.includes(key) || s.keys.includes(e.key));
  return def ? def.action : null;
}
