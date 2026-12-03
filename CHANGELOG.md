# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.7.0] - 2026-12-03

### Added
- **CVE Dossier** (`/cve/CVE-…`): one shareable page per CVE joining NVD
  (CVSS, CWE, affected products, tagged references with exploits and patches
  first), CISA KEV (required action, due date, ransomware), FIRST EPSS and
  OSV.dev (affected open-source packages with fixed versions, via
  `functions/api/osv.js`). Add affected products to Stack Watch in one click and
  copy the dossier as Markdown. Typing any CVE id in the command palette opens
  it, and Dependency Scan links to it.
- **Dependency Scan** (`/deps`): drop a lockfile or SBOM (package-lock,
  package.json, requirements.txt, Pipfile.lock, go.sum/go.mod, Cargo.lock,
  Gemfile.lock, composer.lock, CycloneDX or SPDX JSON). Packages are parsed in
  the browser and checked against OSV.dev by a Pages Function
  (`functions/api/deps.js`). Results are ranked by CISA KEV, then EPSS, then
  severity, with upgrade targets and a Markdown report. Advisory lookups are
  spread round-robin across packages to stay within the 50-subrequest limit.
- **Subscribe to your stack** (`/watch/kev.ics`, `/watch/kev.rss`): a live
  calendar of CISA BOD 22-01 patch deadlines (reminder the day before) and an
  RSS feed of newly exploited CVEs, filtered to your stack. Works with Google
  Calendar, Outlook, Apple Calendar, Slack `/feed` and Feedly; no account, the
  stack lives only in the URL. Copy the links from Stack Watch.
- **SOC wall / TV mode** (`/tv`): chrome-less, auto-cycling big-screen view:
  live map, Threat Pressure Index, exploited this week, KEV pulse, botnet C2
  families, plus a live KEV/C2 ticker. ←/→ slide, Space pause, F fullscreen,
  Esc exit.
- `/.well-known/security.txt` (RFC 9116) pointing to private vulnerability
  reporting.

### Security
- **react-router / react-router-dom 7.18.7** and **cross-spawn 7.1.2**: fix
  npm audit findings (1 critical, 2 high) that were failing CI.
- Exposure Scan refuses to contact a target whose A/AAAA records are not
  public (RFC 1918, loopback, link-local, CGNAT, ULA, documentation ranges):
  SSRF defence in depth on top of the edge's own isolation.
- Functions now send their own hardening headers (CSP `default-src 'none'`,
  CORP same-origin, nosniff, noindex), since `_headers` doesn't apply to them.
  Static responses add `Cross-Origin-Resource-Policy` and long immutable
  caching for hashed assets.

## [3.6.0] - 2026-12-03

### Added
- **Exposure Scan (`/recon`)**: point Thor at a domain and see it the way an
  attacker does, in one passive, key-free pass:
  - **Attack surface**: every hostname with an unexpired certificate in public
    Certificate Transparency logs (crt.sh), newest first.
  - **DNS & mail posture**: SPF, DMARC policy, DNSSEC, CAA → letter grade with
    the reason for every point lost.
  - **Edge posture**: HSTS, CSP, clickjacking, nosniff, Referrer/Permissions
    policy and version leaks from one HTTPS GET → letter grade.
  - **Exposed tech → exploited CVEs**: response headers and cookie names
    fingerprint edge products (F5 BIG-IP, Citrix NetScaler, Fortinet, Ivanti,
    GlobalProtect, Exchange/OWA, IIS, Tomcat, Confluence, Jenkins, …) and join
    them with the live CISA KEV catalog, ransomware use included. One click
    adds a product to Stack Watch.
  - **Copy report** as Markdown.
- Backend: `functions/api/recon.js` (Cloudflare Pages Function). Strict
  public-hostname validation, fixed upstreams only, one GET to the target
  without following redirects or reading the body, 1 h edge cache per domain.

## [3.5.3] - 2026-12-03

### Added
- **Cloudflare Pages deployment**: `functions/feeds/kev.js` and
  `functions/feeds/feodo.js` serve the CISA KEV and Feodo feeds same-origin,
  so production no longer needs the public r.jina.ai relay. Fixed upstream
  URLs only, 8 MB cap, 1 h edge cache. `.node-version` pins the build's Node.

## [3.5.2] - 2026-12-01

### Security
- **Trusted Types** enforced in the production CSP (no policy defined):
  string assignments to DOM XSS sinks now throw, so future DOM-XSS fails
  closed. Verified with zero violations incl. the 3D globe.
- **CodeQL** code scanning (security-extended) on every push/PR + weekly.
  First run found incomplete HTML stripping of HIBP descriptions
  (`<scr<script>ipt>` survived a single pass) — fixed with `stripHtml()`.
- **Lockfile guard** in CI: every dependency must resolve from
  registry.npmjs.org over HTTPS with sha512 integrity before install.
- **.npmrc**: install scripts disabled, registry pinned, exact saves,
  engine-strict; `engines.node >= 22.19`.
- Repository: private vulnerability reporting, secret scanning with push
  protection, Dependabot alerts and security updates enabled.

## [3.5.1] - 2026-12-01

### Security
- **Algorithmic DoS via stacks** — share links / backups could carry
  thousands of stack lines; matching cost 1.2 s (1,500 items) to ~40 s
  (backup-sized) per call, on every refresh and keystroke. Stack capped at
  200 items; KEV/CVE haystacks normalised once. Worst case now ~39 ms.
- **Triage DoS via indicator floods** — 1 MB of crafted text gave ~90k
  indicators, ~1.9 s of heuristics per keystroke and a 90k-row table.
  Capped at 5,000 indicators, deferred analysis, 500-row pages.
- **Geolocation data validated** — ipwho.is responses and the geo cache go
  through one validator (types, coordinate ranges, IPv4 keys).
- **Privacy: no Google Fonts** — IBM Plex is self-hosted; visitors' IPs no
  longer go to Google, and the CSP drops both Google origins.
- **Relay opt-out** — Settings → Privacy → "Use public CORS relay".
- Bounded snapshot / remediation / coverage collections.

## [3.5.0] - 2026-12-01

### Security
- **ReDoS in Triage** — the domain-extraction regex backtracked
  quadratically (320 KB of crafted text froze the tab for ~42 s). Replaced
  with a linear tokenizer; analysed input capped at 1 MB.
- **Feed trust boundary** — every feed (KEV and Feodo can come through a
  public relay) is schema-validated: strict CVE ids and dates, canonical
  IPv4, http(s)-only URLs, single-line capped text, bounded arrays. Before,
  a tampered feed could crash the app, inject lines into `.ics`/SITREP/rule
  exports, or plant `javascript:` links via NVD references.
- **Export injection** — SITREP Markdown escaping (links, HTML, tables,
  @channel), CSV formula guard extended (leading whitespace, full-width
  signs), CR/LF guard for `.ics`, single-line YAML scalars for Sigma.
- **Prototype keys** — own-property lookups for infocon status, remediation
  status and EPSS ids; settings rebuilt from allow-listed keys.
- **Content-Security-Policy** for production builds (no inline/remote
  script, explicit connect-src allow-list) and `referrer: no-referrer`;
  `public/_headers` for frame-ancestors, nosniff, Permissions-Policy, COOP,
  HSTS.
- **Supply chain** — world map data vendored (was a floating-version CDN
  fetch); vitest 5.1.2 fixes dev-tooling advisories (0 vulnerabilities);
  CI read-only token, SHA-pinned actions, `npm ci --ignore-scripts`, audit
  gates; Dependabot.

## [3.4.0] - 2026-12-01

### Added
- **Remediation tracker** — per-CVE status and notes on Priority; resolved items
  leave the queue, Act badge, calendar export and SITREP.
- **MITRE ATT&CK** — CVE → exploitation + impact techniques (CVSS vector, CWE,
  description); technique chips on Priority and a tactic matrix of the last 90
  days of KEV on Brief.
- **Detection coverage** — mark covered techniques on the matrix; weighted
  coverage and the biggest gap.
- **Vendors** (`/vendors`, key `9`) — KEV scorecards with sparklines, trend and
  ransomware share.
- **EPSS movers** — day-over-day EPSS jumps flagged on Priority.
- **Deadline reminders** — alerts two days before an unresolved stack KEV is due.
- **Triage** — offline look-alike / typosquat / punycode and DGA detection,
  investigation pivots, and Sigma / Suricata export of the hits.
- **Stack share links** (URL fragment) with merge / replace import.
- **Workspace backup & restore** in Settings.
- **Print / PDF** for Brief.

### Fixed
- KEV CWE ids were always `undefined` (the live feed sends strings, the
  normaliser read `.cweID`).

## [3.3.0] - 2026-12-01

### Added
- **Priority** (`/priority`, key `8`) — an SSVC patch queue modelled on the CISA
  tree. Recent KEV + fresh NVD CVEs get **Act / Attend / Track\* / Track** from
  exploitation (KEV, EPSS ≥ 10%), automatability and technical impact (CVSS
  v2/v3/v4 vector, or inferred from the description and flagged) and mission
  impact (your declared stack). Each row expands into the full decision path.
- **FIRST EPSS** enrichment — batched, cached 6 h, best-effort.
- **Deadlines → calendar** — RFC 5545 `.ics` export of KEV due dates with a
  day-before reminder, from Priority (Act/Attend) and Stack Watch.
- **Command palette** (`Ctrl/⌘+K`) — fuzzy search over pages, actions, all CVEs,
  the full KEV catalog and live IOCs.
- **KEV pulse** on Brief — 365-day calendar heatmap of KEV additions with rhythm
  stats.
- **Sigma rules** export for C2 IPs, attacker IPs and phishing hosts.
- SITREP gains an SSVC summary line and an "SSVC: Act" table; Priority tab shows
  an Act count badge.

### Fixed
- Notification bell/toasts no longer cover page header chips (moved
  bottom-right, click-through outside the toasts).
- CVEs without CPE data show the reporting CNA instead of a bare dash.
- Mobile: the header stats strip ignored `hidden` (an unlayered `.gridlines`
  rule won), squeezing out the brand and tabs; the footer no longer wraps to
  four lines on phones.

## [3.2.0] - 2026-12-01

### Added
- **Triage** (`/triage`) — paste logs, emails or advisories; IPs, URLs, domains,
  CVE ids and hashes are extracted (defanged forms re-fanged) and matched
  against Feodo C2, DShield, OpenPhish and the full CISA KEV catalog. Copy hits
  or export a CSV. Runs entirely in the browser.
- **Stack Watch** (`/stack`) — declare your products; each is matched against
  every KEV entry and the NVD window and ranked by urgency (overdue /
  ransomware-linked first). Presets, expandable details, nav badge.
- **Stack alerts** — in-app and optional desktop notifications when a new KEV
  entry matches your stack.
- **Brief** (`/brief`) with the **Threat Pressure Index** (0–100, explained per
  factor), **since your last visit** (new KEV/CVEs/C2 and pressure delta,
  NEW badges on KEV cards) and a one-click **Markdown SITREP**.
- **CVSS decoder** — expandable CVE rows with a plain-English reading of the
  vector, CWE link, references and KEV required action.
- Shortcuts `5` `6` `7` for the new pages.

### Changed
- The full KEV catalog is now kept for matching (`kevAll`); dashboard views
  still show the 180-day window.
- Map category filters moved from the header into the map toolbar; header is
  a single row with a scrollable tab bar.
- Route-level code splitting and lazy globe/trends: initial JS 1,854 kB →
  370 kB (515 → 113 kB gzip).

### Fixed
- Map category toggles disappeared when switched off and could not be
  switched back on.
- Date-only fields (KEV dates, breach dates) showed a bogus "05:30 AM" or the
  previous day depending on timezone.

## [3.1.0] - 2026-12-01

### Added
- **KEV remediation tracker** — status tiles and views for overdue, due within
  7 days, on-schedule and ransomware-linked KEV entries, based on the CISA
  BOD 22-01 due dates; paginated KEV cards with a due-status line.
- **Vendor exposure panel** — vendors ranked by KEV count and ransomware use;
  clicking one filters the CVE table.
- **Defanged IOCs** — display/copy toggle (on by default) and *Copy all* for the
  current Intel view.
- **Suricata rules** and **STIX 2.1 bundle** exports.
- **Keyboard shortcuts** with a `?` help sheet.
- **Feed health** dots and a `Feeds N/6` summary in the footer; the version
  label now comes from `package.json`.

### Changed
- **AEGIS theme** — the neon/glassmorphism look is replaced with a sharp,
  single-accent design: IBM Plex Sans/Mono, solid surfaces, no gradients or
  blur, ≤6px radii, left-border selection states, underline tab bars.
- Map no longer gets squeezed by the threat sidebar.

### Fixed
- Feed and relay requests now time out (20s; 6s per geolocation lookup, 15s
  geolocation budget per refresh). Previously one stalled request could leave
  the dashboard on the loading screen indefinitely.
- React-hooks lint errors (ref written during render, setState inside effects).
- `@types/three` declared directly, so strict installers (pnpm) type-check.

## [3.0.2] - 2026-09-17

### Changed
- **Docs rewritten for Thor** — `docs/` previously described the old weather
  app (Open-Meteo endpoints, `AnimatedWeatherIcon`, `RealWorldMap`, …). Every
  page is now accurate: architecture, feed API reference, components (with
  props), customization, troubleshooting, and getting started.
- **Package metadata** — added `description`, `repository`, `homepage`,
  `bugs`, `keywords`, `author`, and `license` to `package.json` for
  npm/GitHub tooling.
- **License** year range updated to 2024-2026.

## [3.0.1] - 2026-09-17

### Fixed
- **Dependencies** — `npm audit fix`: react-router 7.18.4 (open-redirect/XSS/RCE/DoS
  advisories), postcss, nanoid, picomatch, fflate. 0 known vulnerabilities remain.
- **Search** — clicking an IOC (IP/URL) result now navigates to the Threat Intel
  page with the indicator highlighted, instead of silently doing nothing.
- **Share links** — `?event=<id>` deep links are now honored: the referenced
  signal is selected on load and the parameter is stripped from the URL.
- **Map zoom** — wheel handler moved to a native non-passive listener; zoom no
  longer scrolls the page or logs passive-listener warnings.
- **CSV export** — cells are now formula-injection safe (`= + - @` prefixed)
  via a shared `buildCsv` helper; previously only quotes were escaped.
- **DShield feed** — response shape is validated before use; unexpected payloads
  no longer render as garbage rows.

### Changed
- **Settings persist** across reloads via localStorage (`thor_settings_v1`).
- **Feed status** — per-feed ok/error tracking with a visible degraded-mode
  banner when a feed fails silently (e.g. CORS relay outage).
- **Fake geo is labeled** — KEV/CVE hash-scatter markers render with a dashed
  stroke, an "approx" badge in the detail panel, and a legend note.
- **Header filter toggles and map legend** only show categories present in the
  current data (phishing/breach never produce map events).
- **Unknown routes** redirect to the map (catch-all route added).
- **Geo cache** is capped at 5,000 entries (stale-then-oldest eviction).
- Removed the non-functional Light theme option; fonts now load once (HTML link
  only); cleaned up dead code in helpers/Globe3D and a duplicated notification
  type; package version aligned with the UI (3.0.0).

### Added
- **Vitest** with unit tests for severity/date/number helpers, CSV escaping,
  and CVE/KEV feed normalization (`npm test`).

## [3.0.0] - 2026-09-17

### Changed
- **Full rebrand: GeoAlert → Thor** — the project is now a Cyber Threat Intelligence
  Dashboard. All weather and natural-disaster features are removed.

### Added
- **CVE feed** — recent vulnerabilities from NVD 2.0 with CVSS v3.1/v2 scoring,
  attack vectors, vendor extraction, and NVD reference links.
- **CISA KEV catalog** — Known Exploited Vulnerabilities (180-day window) with
  ransomware-campaign flags, required actions, and federal remediation due dates.
- **Malicious IP intel** — Feodo Tracker botnet C2 servers and DShield top attack
  sources, geolocated via ipwho.is (cached 7 days in localStorage).
- **Phishing URL feed** — OpenPhish community feed.
- **Data breaches** — HaveIBeenPwned catalog with pwn counts, data classes,
  verified/sensitive badges, and HIBP links.
- **ISC threat level strip** — live infocon status on the Threat Intel page.
- **Threat world map** — KEV/CVE hash-scatter ("global threat pressure") plus
  geolocated C2/attacker markers with CVSS-based severity pulses.
- **IP blocklist export** — one-click IOC text export for firewall/blocklist use.

### Removed
- Weather page, air-quality page, watchlist, weather comparison, animated weather
  icons, disaster feeds (USGS/EONET), and disaster-specific map/chart features.

---

## [1.0.0] - 2024-12-17

### Added

#### Core Features
- **Interactive World Map** - SVG-based map with real-time disaster markers
- **Multi-source Disaster Data** - Earthquakes (USGS), Natural Events (NASA EONET)
- **Real-time Updates** - Auto-refresh every 30 seconds
- **Disaster Details** - Comprehensive information popups

#### Weather Monitoring
- **Global Weather Page** - 76+ major cities worldwide
- **Region Filtering** - Filter by continent/region
- **City Search** - Find any monitored city
- **Weather Caching** - 30-minute cache to handle rate limits

#### Air Quality
- **AQI Monitoring Page** - 50+ cities with real-time data
- **Health Levels** - Color-coded AQI levels
- **Pollutant Data** - PM2.5, PM10, Ozone, NO₂
- **Health Recommendations** - Based on AQI

#### Visualization
- **3D Globe** - Interactive Three.js globe with disaster markers
- **Disaster Trends** - Charts showing disaster patterns
- **Animated Icons** - CSS-animated weather condition icons
- **Stats Overlay** - Real-time statistics display

#### User Features
- **Watchlist** - Save favorite cities with localStorage
- **Weather Comparison** - Compare up to 4 cities
- **Data Export** - Export to JSON/CSV
- **Settings** - Customize app behavior
- **Notifications** - Toast alerts for new disasters
- **Timeline View** - Chronological disaster timeline
- **Search** - Find locations and disasters

#### Design
- **Cyberpunk Aesthetic** - Dark theme with neon accents
- **Glassmorphism** - Modern glass panel effects
- **Responsive** - Works on all screen sizes
- **Smooth Animations** - Transitions and hover effects

### Technical

- React 19 with TypeScript
- Vite (Rolldown) build system
- Tailwind CSS v4 styling
- Three.js for 3D visualization
- Recharts for data charts
- React Router for navigation
