import { describe, it, expect } from 'vitest';
import { decodeCvssVector } from './cvss';

describe('decodeCvssVector', () => {
  it('decodes a worst-case v3.1 vector', () => {
    const d = decodeCvssVector('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H');
    expect(d.version).toBe('3.1');
    expect(d.metrics).toHaveLength(8);
    expect(d.metrics.every(m => m.risk === 'bad')).toBe(true);
    expect(d.summary).toBe(
      'Remotely exploitable without authentication and with no user interaction — full compromise (data theft, tampering and outage). Impact can spread beyond the vulnerable component.',
    );
  });

  it('describes partial impact and required interaction', () => {
    const d = decodeCvssVector('CVSS:3.0/AV:N/AC:L/PR:L/UI:R/S:U/C:H/I:N/A:N');
    expect(d.summary).toBe('Remotely exploitable by an authenticated attacker but a user must be tricked into acting — severe data theft.');
    expect(d.metrics.find(m => m.key === 'PR')).toMatchObject({ risk: 'warn', meaning: 'Low — basic user account' });
  });

  it('decodes CVSS v2 vectors', () => {
    const d = decodeCvssVector('AV:N/AC:L/Au:N/C:P/I:P/A:P');
    expect(d.version).toBe('2.0');
    expect(d.metrics.map(m => m.key)).toEqual(['AV', 'AC', 'Au', 'C', 'I', 'A']);
    expect(d.summary).toBe('Remotely exploitable without authentication.');
  });

  it('skips unknown metrics and handles empty input', () => {
    expect(decodeCvssVector('CVSS:3.1/AV:L/E:P/RL:O').metrics.map(m => m.key)).toEqual(['AV']);
    expect(decodeCvssVector('').summary).toBe('No CVSS base metrics available.');
  });
});
