/**
 * Subscription URL for the /watch Pages Function. Calendar apps subscribe
 * to webcal:// links (they refetch on their own schedule); RSS stays https.
 * Commas separate stack items, so commas inside an item become spaces.
 */
export function feedUrl(origin: string, kind: 'ics' | 'rss', stack: string[]): string {
  const value = stack.map(s => s.replace(/[,;\n]/g, ' ').trim()).filter(Boolean).join(',');
  const url = `${origin}/watch/kev.${kind}?stack=${encodeURIComponent(value)}`;
  return kind === 'ics' ? url.replace(/^https?:\/\//, 'webcal://') : url;
}
