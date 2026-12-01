// ============================================================
// Thor — workspace backup & sharing
// Everything Thor keeps lives in this browser's localStorage. A backup
// bundles the analyst's own state (stack, remediation notes, settings) into
// one JSON file to move between machines; a share link carries just the
// stack in the URL fragment (never sent to any server).
// ============================================================

/** Keys that hold the analyst's own state. Caches (geo, snapshots) are deliberately excluded. */
export const WORKSPACE_KEYS = [
  'thor_stack_v1',
  'thor_stack_alerts_v1',
  'thor_remediation_v1',
  'thor_settings_v1',
  'thor_defang_v1',
  'thor_coverage_v1',
] as const;

export type WorkspaceKey = (typeof WORKSPACE_KEYS)[number];

export interface WorkspaceFile {
  app: 'thor';
  kind: 'workspace';
  version: 1;
  exportedAt: string;
  data: Partial<Record<WorkspaceKey, string>>;
}

const MAX_VALUE = 512 * 1024;

export function buildWorkspace(read: (key: string) => string | null, now: Date = new Date()): WorkspaceFile {
  const data: WorkspaceFile['data'] = {};
  for (const key of WORKSPACE_KEYS) {
    const v = read(key);
    if (v !== null && v !== '') data[key] = v;
  }
  return { app: 'thor', kind: 'workspace', version: 1, exportedAt: now.toISOString(), data };
}

export type WorkspaceParse = { ok: true; file: WorkspaceFile } | { ok: false; error: string };

/** Validate an uploaded backup. Unknown keys and oversized values are rejected, not silently written. */
export function parseWorkspace(text: string): WorkspaceParse {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Not valid JSON' };
  }
  const f = json as Partial<WorkspaceFile>;
  if (!f || f.app !== 'thor' || f.kind !== 'workspace') return { ok: false, error: 'Not a Thor workspace backup' };
  if (f.version !== 1) return { ok: false, error: `Unsupported backup version ${String(f.version)}` };
  if (!f.data || typeof f.data !== 'object' || Array.isArray(f.data)) return { ok: false, error: 'Backup has no data' };
  const data: WorkspaceFile['data'] = {};
  for (const [k, v] of Object.entries(f.data)) {
    if (!(WORKSPACE_KEYS as readonly string[]).includes(k)) return { ok: false, error: `Unexpected key "${k}"` };
    if (typeof v !== 'string' || v.length > MAX_VALUE) return { ok: false, error: `Invalid value for "${k}"` };
    data[k as WorkspaceKey] = v;
  }
  return { ok: true, file: { app: 'thor', kind: 'workspace', version: 1, exportedAt: String(f.exportedAt ?? ''), data } };
}

// ------------------------------------------------------------
// Stack share links: #stack=<base64url(utf-8)>
// ------------------------------------------------------------

const MAX_STACK = 8000;

function toBase64Url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach(b => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): string | null {
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Fragment for a share link; comments and blank lines are dropped to keep it short. */
export function encodeStackFragment(stackText: string): string {
  const lines = stackText
    .split('\n')
    .map(l => l.replace(/#.*$/, '').trim())
    .filter(Boolean);
  return `stack=${toBase64Url(lines.join('\n'))}`;
}

/** Read a shared stack from a location hash ("#stack=..."); null if absent or malformed. */
export function decodeStackFragment(hash: string): string | null {
  const m = /(?:^#?|&)stack=([A-Za-z0-9_-]+)/.exec(hash);
  if (!m) return null;
  const text = fromBase64Url(m[1]);
  if (text === null || text.length > MAX_STACK) return null;
  // Control characters other than newlines have no business in a stack list
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if ((c < 32 && c !== 10) || c === 127) return null;
  }
  return text.trim() ? text : null;
}

/** Merge shared lines into an existing stack, skipping case-insensitive duplicates. */
export function mergeStacks(existing: string, incoming: string): string {
  const have = new Set(existing.split('\n').map(l => l.trim().toLowerCase()).filter(Boolean));
  const add = incoming.split('\n').map(l => l.trim()).filter(l => l && !have.has(l.toLowerCase()));
  if (!add.length) return existing;
  return (existing.trimEnd() ? existing.trimEnd() + '\n' : '') + add.join('\n') + '\n';
}
