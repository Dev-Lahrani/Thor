// ============================================================
// Thor — IOC helpers
// Defanging for safe sharing of indicators.
// Pure functions, unit-tested in ioc.test.ts.
// ============================================================

// ------------------------------------------------------------
// Defanging — safe to paste into tickets, chat, and email
// ------------------------------------------------------------
export function defang(value: string): string {
  return value
    .replace(/^http(s?):\/\//i, (_m, s: string) => `hxxp${s}[://]`)
    .replace(/\./g, '[.]')
    .replace(/@/g, '[@]');
}
