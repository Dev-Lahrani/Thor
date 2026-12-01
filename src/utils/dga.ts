// ============================================================
// Thor — DGA heuristics
// Malware families generate pseudo-random C2 domains (Domain Generation
// Algorithms): "xkq7v2mhd9pz.top". Humans don't name things that way. A
// conservative score from character entropy, vowel scarcity, digit mixing
// and consonant runs — good enough to raise a hand, not to convict.
// ============================================================

import { registrableDomain } from './lookalike';

export interface DgaScore {
  /** 0 (human) – 1 (machine-generated) */
  score: number;
  entropy: number;
  label: string;
  reasons: string[];
}

/** Shannon entropy in bits per character. */
export function shannonEntropy(s: string): number {
  if (!s) return 0;
  const freq = new Map<string, number>();
  for (const ch of s) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const VOWELS = /[aeiouy]/g;

export function dgaScore(host: string): DgaScore {
  const reg = registrableDomain(host.toLowerCase());
  const label = reg.slice(0, reg.indexOf('.') > 0 ? reg.indexOf('.') : undefined).replace(/-/g, '');
  const reasons: string[] = [];
  const entropy = shannonEntropy(label);
  if (label.length < 8) return { score: 0, entropy, label, reasons: ['short name'] };

  const letters = label.replace(/[^a-z]/g, '');
  const digits = label.length - letters.length;
  const vowelRatio = letters.length ? (letters.match(VOWELS)?.length ?? 0) / letters.length : 0;
  const longestConsonantRun = Math.max(0, ...(letters.match(/[^aeiouy]+/g) ?? ['']).map(r => r.length));

  let score = 0;
  // Entropy normalised against what a label of this length could reach
  const maxH = Math.log2(Math.min(label.length, 36));
  const hNorm = entropy / maxH;
  if (hNorm > 0.9) { score += 0.35; reasons.push(`high entropy ${entropy.toFixed(2)} bits/char`); }
  else if (hNorm > 0.82) score += 0.15;
  if (vowelRatio < 0.22) { score += 0.25; reasons.push(`few vowels (${Math.round(vowelRatio * 100)}%)`); }
  if (longestConsonantRun >= 5) { score += 0.2; reasons.push(`${longestConsonantRun}-consonant run`); }
  if (digits >= 2 && letters.length >= 4 && /\d[a-z]|[a-z]\d/.test(label.replace(/^[a-z]+|\d+$/g, ''))) {
    score += 0.2;
    reasons.push('digits mixed into letters');
  }
  if (label.length >= 16) { score += 0.1; reasons.push(`${label.length}-char name`); }
  return { score: Math.min(1, +score.toFixed(2)), entropy, label, reasons };
}

/** Threshold above which Triage marks a domain as suspicious. */
export const DGA_THRESHOLD = 0.7;
