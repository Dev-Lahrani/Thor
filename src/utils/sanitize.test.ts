import { describe, it, expect } from 'vitest';
import { cleanText, cleanNumber, cleanDay, cleanTimestamp, isCveId, safeHttpUrl, normalizeIpv4, take, stripHtml } from './sanitize';

describe('cleanText', () => {
  it('coerces non-strings, strips controls and line breaks, caps length', () => {
    expect(cleanText({ evil: 1 })).toBe('');
    expect(cleanText(42)).toBe('');
    expect(cleanText('a\r\nUID:x\u0000 b')).toBe('a UID:x b');
    expect(cleanText('  x  ')).toBe('x');
    expect(cleanText('y'.repeat(10_000), 10)).toBe('y'.repeat(10));
  });
});

describe('cleanNumber / dates', () => {
  it('clamps and falls back', () => {
    expect(cleanNumber(9.8, 0, 10)).toBe(9.8);
    expect(cleanNumber(99, 0, 10)).toBe(10);
    expect(cleanNumber('7.5', 0, 10)).toBe(7.5);
    expect(cleanNumber('nope', 0, 10, -1)).toBe(-1);
    expect(cleanNumber(Infinity, 0, 10, 0)).toBe(0);
  });
  it('accepts only real calendar days and parseable timestamps', () => {
    expect(cleanDay('2026-06-30')).toBe('2026-06-30');
    expect(cleanDay('2026-06-30T12:00:00Z')).toBe('2026-06-30');
    expect(cleanDay('2026-02-31')).toBe('');
    expect(cleanDay('2026-06-30\r\nX')).toBe('2026-06-30');
    expect(cleanDay(20260630)).toBe('');
    expect(cleanTimestamp('2026-06-30T12:00:00.000')).toBe('2026-06-30T12:00:00.000');
    expect(cleanTimestamp('soon')).toBe('');
  });
});

describe('identifiers and URLs', () => {
  it('validates CVE ids strictly', () => {
    expect(isCveId('CVE-2024-3400')).toBe(true);
    expect(isCveId('CVE-2024-3400\r\nX-Evil: 1')).toBe(false);
    expect(isCveId('CVE-2024-3400/../../x')).toBe(false);
    expect(isCveId(null)).toBe(false);
  });
  it('allows only credential-free http(s) URLs', () => {
    expect(safeHttpUrl('https://vendor.example/advisory?id=1')).toBe('https://vendor.example/advisory?id=1');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl(' JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeHttpUrl('vbscript:x')).toBeNull();
    expect(safeHttpUrl('https://user:pass@evil.example/')).toBeNull();
    expect(safeHttpUrl('//evil.example')).toBeNull();
    expect(safeHttpUrl('https://x/' + 'a'.repeat(3000))).toBeNull();
  });
  it('normalises IPv4', () => {
    expect(normalizeIpv4('045.010.001.200')).toBe('45.10.1.200');
    expect(normalizeIpv4('1.2.3.256')).toBeNull();
    expect(normalizeIpv4('1.2.3')).toBeNull();
    expect(normalizeIpv4('1.2.3.4; drop')).toBeNull();
    expect(normalizeIpv4(7)).toBeNull();
  });
  it('take bounds arrays', () => {
    expect(take([1, 2, 3], 2)).toEqual([1, 2]);
    expect(take('nope', 2)).toEqual([]);
  });
});

describe('stripHtml', () => {
  it('removes nested/obfuscated tags completely', () => {
    expect(stripHtml('<scr<script>ipt>alert(1)</script>')).toBe('alert(1)');
    expect(stripHtml('<<b>img src=x onerror=alert(1)>')).not.toMatch(/[<>]/);
    expect(stripHtml('a <b>bold</b> &amp; <a href="x">link</a>')).toBe('a bold & link');
  });
  it('does not reintroduce markup via entities', () => {
    expect(stripHtml('&lt;script&gt;')).toBe('&lt;script&gt;');
    expect(stripHtml('It&#39;s &quot;fine&quot;')).toBe('It\'s "fine"');
  });
  it('coerces non-strings', () => {
    expect(stripHtml(null)).toBe('');
  });
});
