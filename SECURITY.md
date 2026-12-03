# Security Policy

## Supported versions

Thor is a client-side application with **no backend, no accounts, and no
secrets** — which keeps the attack surface small, but not zero.

| Version | Supported |
|---------|-----------|
| 3.5.x   | ✅        |
| < 3.5   | ❌        |

## Reporting a vulnerability

If you find a security issue, **please do not open a public issue or PR.**

Use GitHub's private vulnerability reporting:

1. Go to the **Security** tab of this repository
2. Click **"Report a vulnerability"**
3. Include: description, affected version, reproduction steps, and (if
   possible) a proof of concept

If private reporting is unavailable, email the contact in
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) with the subject line
`[Thor Security]`.

### What counts as a security issue here?

Worth reporting:

- XSS vectors via feed-supplied data (CVE descriptions, IOC values, breach
  metadata are third-party data rendered in the DOM)
- CSV/formula injection escaping export protections
- Dependency compromises or malicious supply-chain changes
- Anything that executes code, exfiltrates data, or breaks the
  "no keys, no telemetry" promise

Not worth reporting:

- "The app fetches public threat feeds" — that's the whole point 🙂
- Missing CSP headers on a local-only dev server
- Rate-limit complaints against third-party APIs

## Hardening in place

Thor treats every feed, every pasted text and every imported file as
untrusted. Summary of the controls (details in the code comments):

| Area | Control |
|---|---|
| Feed data | Schema validation at the trust boundary (`src/utils/sanitize.ts`): strict CVE ids and calendar dates, canonical IPv4, http(s)-only URLs without credentials, single-line length-capped text, bounded arrays. KEV and Feodo may arrive through a public CORS relay, so they get the same treatment as everything else. |
| Rendering | React text rendering only — no `dangerouslySetInnerHTML`, `innerHTML` or `eval`. Feed URLs become links only after `safeHttpUrl`; all external links use `rel="noopener noreferrer"`. |
| Exports | CSV formula neutralisation (incl. leading whitespace and full-width signs); Markdown escaping of links/HTML/tables and Slack mass mentions in the SITREP; RFC 5545 escaping plus a CR/LF guard for `.ics`; single-line YAML scalars for Sigma; quote/semicolon stripping for Suricata. |
| Paste-in triage | Linear-time indicator extraction (a quadratic regex was a ReDoS — fixed), 1 MB analysis cap, offline heuristics, pivots are links that send nothing until clicked. |
| Local state | Every localStorage value and imported backup is re-validated on read (allow-listed keys, own-property lookups only, size caps). |
| Browser policy | Production builds ship a strict Content-Security-Policy `<meta>` (no inline/remote script, no eval, explicit `connect-src` allow-list, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, and **Trusted Types** with no policy — `innerHTML`/`eval`-style sinks reject strings outright, so a future DOM-XSS bug fails closed) and `referrer: no-referrer`. The world map and the IBM Plex fonts are vendored/self-hosted — no CDN or Google Fonts request, so no visitor IP or referrer goes anywhere but the threat feeds. |
| Supply chain | CI runs with a read-only token on pinned action SHAs, verifies every lockfile entry resolves from registry.npmjs.org with sha512 integrity before `npm ci --ignore-scripts`, and gates on `npm audit`. CodeQL (security-extended) scans every push. `.npmrc` disables install scripts locally too. Dependabot version + security updates, secret scanning with push protection, and private vulnerability reporting are enabled on the repository. |

### Deploying

A `<meta>` CSP cannot set `frame-ancestors`, and some headers only work as
real response headers. `public/_headers` (Netlify / Cloudflare Pages format)
sets them; on other hosts configure the equivalent:

```
X-Frame-Options: DENY
Content-Security-Policy: frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
Cross-Origin-Opener-Policy: same-origin
Strict-Transport-Security: max-age=31536000; includeSubDomains
```

To keep feed requests away from the public relay entirely, serve Thor behind
the same-origin `/feeds/kev` and `/feeds/feodo` proxies (as `vite preview`
does) — the app tries those first — and/or switch off **Settings → Privacy →
Use public CORS relay**, after which Thor never contacts the relay.

On **Cloudflare Pages** this is built in: `functions/feeds/` holds Pages
Functions that serve both feeds same-origin. They fetch only their fixed
upstream URL (nothing from the request is forwarded, so they are not an open
proxy), cap the body at 8 MB and edge-cache it for an hour. Build command
`npm run build`, output directory `dist`; `.node-version` pins Node.

## What to expect

- **Acknowledgment** within 72 hours
- **Triage & fix timeline** — critical issues patched within 7 days;
  others within 30 days
- **Credit** — if you'd like, you'll be credited in the release notes and
  README (opt-in)

## Disclosure policy

We follow coordinated disclosure: we ask that you keep the issue private
until a fix is released, and we'll publish an advisory with credit once a
patched version is available.
