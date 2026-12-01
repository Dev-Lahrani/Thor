import { describe, it, expect } from 'vitest';
import { attackFor, countTechniques, techniqueUrl, TECHNIQUES as T } from './attack';

describe('attackFor', () => {
  it('reads the exploitation technique from the vector', () => {
    expect(attackFor({ cwes: ['CWE-78'], vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }).exploitation).toBe(T.publicApp);
    expect(attackFor({ cwes: ['CWE-416'], vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H' }).exploitation).toBe(T.clientExec);
    expect(attackFor({ cwes: ['CWE-269'], vector: 'CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H' }).exploitation).toBe(T.privEsc);
  });

  it('falls back to the description and flags it', () => {
    const m = attackFor({ cwes: ['CWE-416'], text: 'allows a remote attacker to execute code via a crafted web page' });
    expect(m.exploitation).toBe(T.clientExec);
    expect(m.inferred).toBe(true);
    expect(attackFor({ cwes: ['CWE-20'], text: 'Windows kernel elevation of privilege' }).exploitation).toBe(T.privEsc);
  });

  it('maps CWE classes to impacts, de-duplicated', () => {
    expect(attackFor({ cwes: ['CWE-434', 'CWE-78'] }).impacts.map(x => x.id)).toEqual(['T1505.003', 'T1059']);
    expect(attackFor({ cwes: ['CWE-22'] }).impacts.map(x => x.id)).toEqual(['T1083', 'T1005']);
    expect(attackFor({ cwes: ['CWE-287'] }).impacts).toEqual([T.validAccounts]);
    expect(attackFor({ cwes: ['CWE-20'], text: 'remote code execution' }).impacts).toEqual([T.cmd]);
    expect(attackFor({ cwes: [] }).impacts).toEqual([]);
  });
});

describe('countTechniques / techniqueUrl', () => {
  it('aggregates and links sub-techniques', () => {
    const rows = [
      { id: 'A', mapping: attackFor({ cwes: ['CWE-78'] }) },
      { id: 'B', mapping: attackFor({ cwes: ['CWE-94'] }) },
      { id: 'C', mapping: attackFor({ cwes: ['CWE-22'] }) },
    ];
    const c = countTechniques(rows);
    expect(c[0]).toMatchObject({ technique: { id: 'T1190' }, count: 3 });
    expect(c.find(x => x.technique.id === 'T1059')?.cves).toEqual(['A', 'B']);
    expect(techniqueUrl('T1505.003')).toBe('https://attack.mitre.org/techniques/T1505/003/');
  });
});
