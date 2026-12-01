import { describe, it, expect } from 'vitest';
import { resolveShortcut } from './shortcuts';

describe('resolveShortcut', () => {
  it('maps number keys to pages', () => {
    expect(resolveShortcut({ key: '2' })).toEqual({ type: 'navigate', to: '/vulnerabilities' });
  });

  it('is case-insensitive for letters', () => {
    expect(resolveShortcut({ key: 'R' })).toEqual({ type: 'refresh' });
  });

  it('ignores keys with modifiers so browser shortcuts still work', () => {
    expect(resolveShortcut({ key: 'r', ctrlKey: true })).toBeNull();
    expect(resolveShortcut({ key: 'r', metaKey: true })).toBeNull();
  });

  it('ignores shortcuts while typing, except Escape', () => {
    expect(resolveShortcut({ key: 'r', targetTag: 'input' })).toBeNull();
    expect(resolveShortcut({ key: '/', targetEditable: true })).toBeNull();
    expect(resolveShortcut({ key: 'Escape', targetTag: 'INPUT' })).toEqual({ type: 'close' });
  });

  it('opens the palette with Ctrl/Cmd+K, even while typing', () => {
    expect(resolveShortcut({ key: 'k', ctrlKey: true })).toEqual({ type: 'palette' });
    expect(resolveShortcut({ key: 'K', metaKey: true, targetTag: 'INPUT' })).toEqual({ type: 'palette' });
    expect(resolveShortcut({ key: 'k' })).toBeNull();
  });

  it('returns null for unbound keys', () => {
    expect(resolveShortcut({ key: 'z' })).toBeNull();
  });
});
