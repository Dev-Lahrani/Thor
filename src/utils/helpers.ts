import type { CategoryInfo, ThreatCategory, SeverityLevel, AlertLevel } from '../types';

// ------------------------------------------------------------
// Category styling — KEV red, malicious IP orange, phishing pink, breach purple
// ------------------------------------------------------------
export const CATEGORY_INFO: Record<ThreatCategory, CategoryInfo> = {
  kev: {
    id: 'kev',
    label: 'KEV Exploits',
    color: '#e4493f',
    bgColor: 'rgba(228, 73, 63, 0.2)',
    borderColor: 'rgba(228, 73, 63, 0.5)',
  },
  maliciousIp: {
    id: 'maliciousIp',
    label: 'Malicious IPs',
    color: '#e8711f',
    bgColor: 'rgba(232, 113, 31, 0.2)',
    borderColor: 'rgba(232, 113, 31, 0.5)',
  },
  phishing: {
    id: 'phishing',
    label: 'Phishing',
    color: '#d4a62e',
    bgColor: 'rgba(212, 166, 46, 0.2)',
    borderColor: 'rgba(212, 166, 46, 0.5)',
  },
  breach: {
    id: 'breach',
    label: 'Breaches',
    color: '#4a90b8',
    bgColor: 'rgba(74, 144, 184, 0.2)',
    borderColor: 'rgba(74, 144, 184, 0.5)',
  },
};

export const CATEGORY_ORDER: Array<CategoryInfo['id']> = ['kev', 'maliciousIp', 'phishing', 'breach'];

// ------------------------------------------------------------
// Severity styling — CVSS bands (low / medium / high / critical)
// ------------------------------------------------------------
export const SEVERITY_ORDER: SeverityLevel[] = ['low', 'medium', 'high', 'critical'];

export const SEVERITY_COLORS: Record<SeverityLevel, { bg: string; text: string; border: string }> = {
  low: { bg: 'bg-green-500/20', text: 'text-green-400', border: 'border-green-500/50' },
  medium: { bg: 'bg-yellow-500/20', text: 'text-yellow-400', border: 'border-yellow-500/50' },
  high: { bg: 'bg-orange-500/20', text: 'text-orange-400', border: 'border-orange-500/50' },
  critical: { bg: 'bg-red-500/20', text: 'text-red-400', border: 'border-red-500/50' },
};

export const SEVERITY_MAP_COLORS: Record<SeverityLevel, { fill: string; stroke: string; pulse: boolean }> = {
  low: { fill: '#4a90b820', stroke: '#4a90b8', pulse: false },
  medium: { fill: '#d4a62e20', stroke: '#d4a62e', pulse: false },
  high: { fill: '#e8711f20', stroke: '#e8711f', pulse: true },
  critical: { fill: '#e4493f20', stroke: '#e4493f', pulse: true },
};

export const ALERT_PULSE_SPEEDS: Record<AlertLevel, string> = {
  green: 'none',
  yellow: '2s',
  orange: '1.5s',
  red: '0.8s',
};

export const ALERT_COLORS: Record<AlertLevel, { bg: string; text: string; pulse: boolean }> = {
  green: { bg: 'bg-green-500/20', text: 'text-green-400', pulse: false },
  yellow: { bg: 'bg-yellow-500/20', text: 'text-yellow-400', pulse: false },
  orange: { bg: 'bg-orange-500/20', text: 'text-orange-400', pulse: true },
  red: { bg: 'bg-red-500/20', text: 'text-red-400', pulse: true },
};

export function severityIndex(sev: SeverityLevel): number {
  return SEVERITY_ORDER.indexOf(sev);
}

// ------------------------------------------------------------
// Date formatting
// ------------------------------------------------------------
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Format a timestamp for display. Date-only strings (KEV dateAdded/dueDate,
 * HIBP breachDate) are shown without a time and in UTC — otherwise UTC
 * midnight renders as e.g. "05:30 AM" (IST) or the previous day (US).
 */
export function formatDate(dateString: string): string {
  if (DATE_ONLY.test(dateString)) {
    return new Date(`${dateString}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDate(dateString);
}

// ------------------------------------------------------------
// Number formatting
// ------------------------------------------------------------
export function formatCompactNumber(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

// ------------------------------------------------------------
// Map projection — [lon, lat] to SVG viewBox 0 0 1000 500 (equirectangular,
// matches the TopoJSON land rendering in ThreatMap)
// ------------------------------------------------------------
export function coordsToMapPosition(lon: number, lat: number): { x: number; y: number } {
  const x = ((lon + 180) / 360) * 1000;
  const y = ((90 - lat) / 180) * 500;
  return { x, y };
}

/**
 * Short label for a CVE's reporting CNA, used when NVD hasn't attached CPE
 * vendor data yet. NVD's `sourceIdentifier` is usually an email
 * ("psirt@paloaltonetworks.com") but some CNAs use an opaque UUID.
 */
export function cnaLabel(sourceIdentifier?: string): string {
  const s = (sourceIdentifier ?? '').trim().toLowerCase();
  if (!s) return '—';
  const at = s.lastIndexOf('@');
  if (at >= 0 && at < s.length - 1) return `via ${s.slice(at + 1)}`;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/.test(s)) return 'via CNA (unlisted)';
  return `via ${s}`;
}
