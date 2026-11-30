import { useEffect, useMemo, useRef } from 'react';
import { useThreat } from '../context/ThreatContext';
import { useStackText } from './useStack';
import { matchStack, newStackHits, parseStack, STACK_ALERTS_KEY } from '../utils/stack';
import { sessionBaseline } from '../utils/snapshot';
import { scatterCoordinates } from '../services/api';

export function desktopAlertsEnabled(): boolean {
  try {
    return localStorage.getItem(STACK_ALERTS_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Raise an alert when a KEV entry that matches the user's stack appears for
 * the first time — compared against the previous visit on load, then against
 * the previous refresh. Optionally mirrored as a desktop notification.
 */
export function useStackAlerts(): void {
  const { kev, kevAll, cves, pushAlert, lastUpdated } = useThreat();
  const [stackText] = useStackText();
  const matches = useMemo(() => matchStack(parseStack(stackText), kevAll, cves), [stackText, kevAll, cves]);

  // KEV ids already accounted for. Starts from the previous visit; null until
  // there is one, so a first-ever visit doesn't alert on everything.
  const seenRef = useRef<Set<string> | null | undefined>(undefined);

  useEffect(() => {
    if (!lastUpdated || kevAll.length === 0) return;
    if (seenRef.current === undefined) {
      const b = sessionBaseline();
      seenRef.current = b ? new Set(b.kev) : null;
    }
    const hits = newStackHits(matches, seenRef.current);
    for (const { item, kev } of hits) {
      const ransomware = kev.knownRansomwareCampaignUse === 'Known';
      pushAlert({
        id: `stack-${kev.cveID}`,
        category: 'kev',
        title: `${kev.cveID} hits your stack (${item.raw})${ransomware ? ' · ransomware' : ''}`,
        description: kev.vulnerabilityName,
        coordinates: scatterCoordinates(kev.cveID),
        approxLocation: true,
        date: kev.dateAdded,
        severity: 'critical',
        alertLevel: 'red',
        source: 'CISA-KEV',
        sourceUrl: `https://nvd.nist.gov/vuln/detail/${kev.cveID}`,
        magnitudeLabel: ransomware ? 'RANSOMWARE' : 'KEV',
      });
      if (desktopAlertsEnabled() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(`Thor · ${kev.cveID} affects ${item.raw}`, {
            body: `${kev.vulnerabilityName}${ransomware ? ' — known ransomware use' : ''}. Due ${kev.dueDate}.`,
            tag: `thor-${kev.cveID}`,
          });
        } catch {
          /* notifications unsupported in this context */
        }
      }
    }
    // Every KEV currently in the feed is now "seen": later refreshes only alert
    // on genuinely new entries, and adding an item to the stack doesn't replay
    // its existing history as alerts.
    const seen = seenRef.current ?? new Set<string>();
    kev.forEach(k => seen.add(k.cveID));
    seenRef.current = seen;
  }, [lastUpdated, kev, kevAll.length, matches, pushAlert]);
}
