// ============================================================
// Thor — lookalike / typosquat domain detection
// Flags domains impersonating well-known brands, the bread and butter of
// credential phishing: homoglyphs (m1crosoft), typos (paypa1, gooogle),
// combo-squats (login-microsoft-support) and punycode (xn--).
// Pure and offline: nothing is looked up.
// ============================================================

export type LookalikeKind = 'homoglyph' | 'typo' | 'combo' | 'punycode';

export interface LookalikeHit {
  brand: string;
  /** The brand's real domain, for the analyst's comparison */
  legit: string;
  kind: LookalikeKind;
  /** The token of the domain that matched */
  token: string;
}

/** Brand → legitimate registrable domains. Keep names ≥ 4 chars to avoid noise. */
export const BRANDS: Record<string, string[]> = {
  microsoft: ['microsoft.com', 'microsoftonline.com', 'live.com', 'office.com', 'azure.com', 'windows.net', 'sharepoint.com'],
  office365: ['office365.com', 'office.com'],
  outlook: ['outlook.com', 'live.com', 'office.com'],
  onedrive: ['onedrive.com', 'live.com'],
  paypal: ['paypal.com', 'paypal.me'],
  apple: ['apple.com', 'icloud.com'],
  icloud: ['icloud.com', 'apple.com'],
  google: ['google.com', 'gmail.com', 'googleusercontent.com', 'gstatic.com', 'youtube.com'],
  gmail: ['gmail.com', 'google.com'],
  amazon: ['amazon.com', 'amazonaws.com', 'amazon.co.uk', 'amazon.de'],
  netflix: ['netflix.com'],
  facebook: ['facebook.com', 'fb.com', 'meta.com'],
  instagram: ['instagram.com'],
  linkedin: ['linkedin.com'],
  dropbox: ['dropbox.com'],
  docusign: ['docusign.com', 'docusign.net'],
  adobe: ['adobe.com'],
  chase: ['chase.com'],
  wellsfargo: ['wellsfargo.com'],
  bankofamerica: ['bankofamerica.com'],
  coinbase: ['coinbase.com'],
  binance: ['binance.com'],
  metamask: ['metamask.io'],
  steam: ['steampowered.com', 'steamcommunity.com'],
  steamcommunity: ['steamcommunity.com'],
  github: ['github.com', 'github.io'],
  okta: ['okta.com'],
  salesforce: ['salesforce.com', 'force.com'],
  dhl: ['dhl.com', 'dhl.de'],
  fedex: ['fedex.com'],
  usps: ['usps.com'],
  whatsapp: ['whatsapp.com', 'whatsapp.net'],
  telegram: ['telegram.org', 't.me'],
  yahoo: ['yahoo.com'],
  roblox: ['roblox.com'],
  discord: ['discord.com', 'discord.gg'],
};

// Fuzzy (edit-distance / embedded) matching only for brands at least this long;
// shorter ones ("chase", "steam", "apple") collide with ordinary words
// ("purchase", "stream", "apply") and only match exactly or via homoglyphs.
const FUZZY_MIN = 6;

const HOMOGLYPHS: Array<[RegExp, string]> = [
  [/rn/g, 'm'],
  [/vv/g, 'w'],
  [/0/g, 'o'],
  [/1/g, 'l'],
  [/!/g, 'i'],
  [/3/g, 'e'],
  [/4/g, 'a'],
  [/5/g, 's'],
  [/7/g, 't'],
  [/8/g, 'b'],
  [/\$/g, 's'],
  [/@/g, 'a'],
];

/** Map look-alike characters back to letters ("paypa1" → "paypal"). */
export function deconfuse(s: string): string {
  let out = s.toLowerCase();
  for (const [re, ch] of HOMOGLYPHS) out = out.replace(re, ch);
  return out;
}

/** "1" reads as both "l" and "i": try both ("m1crosoft" → "microsoft"). */
export function deconfuseVariants(s: string): string[] {
  const a = deconfuse(s);
  const b = deconfuse(s.toLowerCase().replace(/1/g, 'i'));
  return a === b ? [a] : [a, b];
}

/** Levenshtein distance with an early exit above `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      // Adjacent transposition counts as one edit ("gogole")
      const sub = prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, sub);
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'ac', 'edu']);

/** Approximate registrable domain: last two labels, or three for co.uk-style suffixes. */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  if (labels.length <= 2) return labels.join('.');
  const sld = labels[labels.length - 2];
  const tld = labels[labels.length - 1];
  return tld.length === 2 && SECOND_LEVEL.has(sld) ? labels.slice(-3).join('.') : labels.slice(-2).join('.');
}

function isLegit(host: string): boolean {
  const reg = registrableDomain(host);
  return Object.values(BRANDS).some(list => list.includes(reg));
}

/**
 * Check a host for brand impersonation. Returns the strongest hit or null.
 * Order of strength: punycode/homoglyph > typo > combo.
 */
export function detectLookalike(host: string): LookalikeHit | null {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (!h.includes('.') || isLegit(h)) return null;
  const reg = registrableDomain(h);
  // Everything left of the public suffix: "login-m1crosoft-support.com" -> "login-m1crosoft-support"
  const name = reg.slice(0, reg.indexOf('.'));
  const sub = h.slice(0, Math.max(0, h.length - reg.length - 1));
  const raw = [...name.split('-'), name.replace(/-/g, ''), ...(sub ? sub.split(/[.-]/) : [])].filter(t => t.length >= 3);

  if (h.split('.').some(l => l.startsWith('xn--'))) {
    // Internationalised label: can't decode reliably offline, but it's worth a look
    return { brand: 'unknown', legit: '—', kind: 'punycode', token: h.split('.').find(l => l.startsWith('xn--'))! };
  }

  let best: LookalikeHit | null = null;
  const rank: Record<LookalikeKind, number> = { punycode: 4, homoglyph: 3, typo: 2, combo: 1 };
  const consider = (hit: LookalikeHit) => {
    if (!best || rank[hit.kind] > rank[best.kind]) best = hit;
  };

  for (const token of raw) {
    const variants = deconfuseVariants(token);
    for (const [brand, legit] of Object.entries(BRANDS)) {
      if (token === brand) {
        // Exact brand name inside a foreign domain: combo-squat (in the name) or
        // brand-as-subdomain (microsoft.evil.com). Both are classic phishing.
        consider({ brand, legit: legit[0], kind: 'combo', token });
        continue;
      }
      if (variants.includes(brand)) {
        consider({ brand, legit: legit[0], kind: 'homoglyph', token });
        continue;
      }
      if (brand.length < FUZZY_MIN || token.length < FUZZY_MIN - 1) continue;
      const max = brand.length >= 9 ? 2 : 1;
      if (variants.some(v => editDistance(v, brand, max) <= max)) {
        consider({ brand, legit: legit[0], kind: 'typo', token });
        continue;
      }
      // Brand embedded in a longer token ("microsoftsupport", "rnicrosoftlogin")
      const embedded = variants.find(v => v.length > brand.length && v.includes(brand));
      if (embedded) {
        consider({ brand, legit: legit[0], kind: token.includes(brand) ? 'combo' : 'homoglyph', token });
      }
    }
  }
  return best;
}

export const LOOKALIKE_LABEL: Record<LookalikeKind, string> = {
  homoglyph: 'look-alike characters',
  typo: 'typosquat',
  combo: 'brand in a foreign domain',
  punycode: 'internationalised (punycode) name',
};
