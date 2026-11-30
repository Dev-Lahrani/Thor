import { describe, it, expect } from 'vitest';
import { defang } from './ioc';

describe('defang', () => {
  it('defangs IPv4 addresses', () => {
    expect(defang('185.220.101.4')).toBe('185[.]220[.]101[.]4');
  });

  it('defangs URLs: scheme, dots, and @', () => {
    expect(defang('https://login.example.com/a.php')).toBe('hxxps[://]login[.]example[.]com/a[.]php');
    expect(defang('http://user@evil.test')).toBe('hxxp[://]user[@]evil[.]test');
  });

  it('is case-insensitive on the scheme', () => {
    expect(defang('HTTP://x.io')).toBe('hxxp[://]x[.]io');
  });
});
