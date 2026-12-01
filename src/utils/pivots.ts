// ============================================================
// Thor — investigation pivots
// One-click links from an indicator to the public tools an analyst would
// check next. Links only: nothing is sent anywhere until the analyst clicks.
// ============================================================

import type { ExtractedKind } from './triage';

export interface Pivot {
  label: string;
  url: string;
}

const enc = encodeURIComponent;

export function pivotsFor(kind: ExtractedKind, value: string): Pivot[] {
  switch (kind) {
    case 'ipv4':
      return [
        { label: 'AbuseIPDB', url: `https://www.abuseipdb.com/check/${enc(value)}` },
        { label: 'GreyNoise', url: `https://viz.greynoise.io/ip/${enc(value)}` },
        { label: 'Shodan', url: `https://www.shodan.io/host/${enc(value)}` },
        { label: 'VirusTotal', url: `https://www.virustotal.com/gui/ip-address/${enc(value)}` },
      ];
    case 'domain':
      return [
        { label: 'urlscan', url: `https://urlscan.io/search/#${enc(`domain:${value}`)}` },
        { label: 'VirusTotal', url: `https://www.virustotal.com/gui/domain/${enc(value)}` },
        { label: 'crt.sh', url: `https://crt.sh/?q=${enc(value)}` },
      ];
    case 'url': {
      let host = '';
      try { host = new URL(value).hostname; } catch { /* keep empty */ }
      return [
        { label: 'urlscan', url: `https://urlscan.io/search/#${enc(host ? `page.domain:${host}` : value)}` },
        { label: 'VirusTotal', url: `https://www.virustotal.com/gui/search/${enc(value)}` },
      ];
    }
    case 'cve':
      return [
        { label: 'NVD', url: `https://nvd.nist.gov/vuln/detail/${enc(value)}` },
        { label: 'CVE.org', url: `https://www.cve.org/CVERecord?id=${enc(value)}` },
        { label: 'EPSS', url: `https://api.first.org/data/v1/epss?cve=${enc(value)}` },
      ];
    case 'md5':
    case 'sha1':
    case 'sha256':
      return [
        { label: 'VirusTotal', url: `https://www.virustotal.com/gui/file/${enc(value)}` },
        { label: 'MalwareBazaar', url: `https://bazaar.abuse.ch/browse.php?search=${enc(`${kind === 'sha256' ? 'sha256' : kind}:${value}`)}` },
      ];
  }
}
