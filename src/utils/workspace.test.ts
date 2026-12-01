import { describe, it, expect } from 'vitest';
import { buildWorkspace, parseWorkspace, encodeStackFragment, decodeStackFragment, mergeStacks } from './workspace';

describe('workspace backup', () => {
  const store: Record<string, string> = {
    thor_stack_v1: 'citrix\nfortinet fortios',
    thor_remediation_v1: '{"CVE-2024-3400":{"status":"patched","note":"","updatedAt":"2026-01-01T00:00:00Z"}}',
    thor_geo_cache_v1: '{"huge":"cache"}',
    thor_defang_v1: '',
  };
  const file = buildWorkspace(k => store[k] ?? null, new Date('2026-06-30T00:00:00Z'));

  it('bundles only analyst state, skipping caches and empty values', () => {
    expect(Object.keys(file.data).sort()).toEqual(['thor_remediation_v1', 'thor_stack_v1']);
    expect(file.exportedAt).toBe('2026-06-30T00:00:00.000Z');
  });

  it('round-trips and rejects anything unexpected', () => {
    const parsed = parseWorkspace(JSON.stringify(file));
    expect(parsed.ok && parsed.file.data).toEqual(file.data);
    expect(parseWorkspace('nope')).toEqual({ ok: false, error: 'Not valid JSON' });
    expect(parseWorkspace('{"app":"other"}').ok).toBe(false);
    expect(parseWorkspace(JSON.stringify({ ...file, version: 2 })).ok).toBe(false);
    const evil = parseWorkspace(JSON.stringify({ ...file, data: { ...file.data, token: 'x' } }));
    expect(evil).toEqual({ ok: false, error: 'Unexpected key "token"' });
    expect(parseWorkspace(JSON.stringify({ ...file, data: { thor_stack_v1: 42 } })).ok).toBe(false);
  });
});

describe('stack share links', () => {
  it('round-trips unicode, dropping comments and blank lines', () => {
    const frag = encodeStackFragment('# edge\ncitrix netscaler\n\nmicrosoft exchange  # mail\nZürich Ŝoftware');
    expect(frag).toMatch(/^stack=[A-Za-z0-9_-]+$/);
    expect(decodeStackFragment(`#${frag}`)).toBe('citrix netscaler\nmicrosoft exchange\nZürich Ŝoftware');
    expect(decodeStackFragment(`#foo=1&${frag}`)).toBe('citrix netscaler\nmicrosoft exchange\nZürich Ŝoftware');
  });

  it('rejects missing, malformed or hostile fragments', () => {
    expect(decodeStackFragment('')).toBeNull();
    expect(decodeStackFragment('#stack=%%%')).toBeNull();
    expect(decodeStackFragment(`#stack=${btoa('a\u0000b')}`)).toBeNull();
    expect(decodeStackFragment(`#stack=${btoa('x'.repeat(9000))}`)).toBeNull();
  });

  it('merges without duplicates', () => {
    expect(mergeStacks('citrix\n', 'Citrix\nfortinet')).toBe('citrix\nfortinet\n');
    expect(mergeStacks('', 'a\nb')).toBe('a\nb\n');
    expect(mergeStacks('a\n', 'A')).toBe('a\n');
  });
});
