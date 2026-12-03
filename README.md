<div align="center">

# ⚡ Thor

**A live, key-free cyber threat intelligence dashboard.**

Real-time map of actively exploited vulnerabilities, botnet C2 servers, attack
sources, phishing infrastructure, and data breaches — in a sharp, briefing-room
style interface. No API keys. No accounts. No telemetry.

### 🌐 [**Open the live dashboard → thor.packetghost.tech**](https://thor.packetghost.tech)

[![Live](https://img.shields.io/badge/live-thor.packetghost.tech-e8711f?logo=cloudflare&logoColor=white)](https://thor.packetghost.tech)
[![CI](https://github.com/Dev-Lahrani/Thor/actions/workflows/ci.yml/badge.svg)](https://github.com/Dev-Lahrani/Thor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Tests](https://img.shields.io/badge/tests-293%20passing-success)](#-development)
[![React 19](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-007ACC?logo=typescript&logoColor=white)](https://www.typescriptlang.org)

![Thor dashboard — live threat map](docs/screenshots/dashboard.png)

</div>

---

## Why Thor?

Most threat-intel tooling is either enterprise-priced, buried behind API keys,
or ugly terminal output. Thor aggregates the **best free intelligence feeds**
into a single live dashboard you can run in 30 seconds:

- 🔓 **Zero configuration** — clone, install, run. Nothing to sign up for.
- 🌍 **Geospatial** — see where threats originate, not just lists of IPs.
- 🎯 **Exploit-focused** — CISA KEV data means you see what's *actually being
  exploited*, not just what's newly disclosed.
- 📤 **Actionable** — export IOCs as CSV/JSON or a firewall-ready blocklist.
- 🔒 **Private by design** — client-side only; no backend, no keys, no tracking.

### What other free dashboards don't do

- **Decisions, not scores.** Every exploited or new CVE gets an
  [SSVC](https://www.cisa.gov/stakeholder-specific-vulnerability-categorization-ssvc)
  decision — **Act / Attend / Track\* / Track** — from exploitation (KEV, FIRST
  EPSS), automatability, technical impact and *whether it's in your stack*,
  with the whole decision path drawn out so you can defend it — then track
  each one to *patched / mitigated / accepted* with notes.
- **Finds your detection gaps.** Every exploited CVE is mapped to MITRE
  ATT&CK; mark what your detections cover and Thor shows which techniques
  live exploitation is hitting that you'd never see.
- **Catches the phish nobody listed yet.** Triage flags look-alike domains
  (`m1crosoft`, `paypa1`, `paypal-secure-login`), DGA beacons and punycode —
  offline — and turns the hits into Sigma or Suricata rules in one click.
- **Sees it coming.** EPSS movers highlight CVEs whose exploitation odds just
  jumped, before they land in KEV.
- **It's about *you*, not just the internet.** Declare your stack once and Thor
  tells you which of your products are being exploited right now, how late
  you are on CISA's deadlines, and pings you when a new one lands.
- **Paste anything, get a verdict.** Drop in an auth log, a phishing email or a
  vendor advisory: Thor pulls out every IP, URL, domain, CVE and hash (even
  defanged ones) and checks them against live C2, phishing and KEV data —
  entirely in your browser.
- **One number, fully explained.** The Threat Pressure Index turns the day's
  feeds into a 0–100 reading where every point is accounted for.
- **Knows what changed.** Thor remembers your last visit and shows the new
  exploited vulns, new CVEs and C2 churn since then.
- **Writes the update for you.** A one-click Markdown SITREP for Slack, Jira or
  email — defanged, with your stack's exposure up top.

## 🖼️ Screenshots

| Priority — SSVC decisions with the decision path |
|---|
| ![Priority page](docs/screenshots/priority.png) |

| Brief — pressure index, KEV pulse, what changed, SITREP |
|---|
| ![Brief page](docs/screenshots/brief.png) |

| ATT&CK matrix of live exploitation, with your detection gaps |
|---|
| ![ATT&CK matrix](docs/screenshots/attack.png) |

| Vendors — who keeps getting exploited | Command palette (Ctrl/⌘+K) |
|---|---|
| ![Vendor scorecards](docs/screenshots/vendors.png) | ![Command palette](docs/screenshots/palette.png) |

| Stack Watch | Triage |
|---|---|
| ![Stack watch with an alert](docs/screenshots/stack.png) | ![Paste-in triage](docs/screenshots/triage.png) |

| Vulnerabilities | Threat Intel |
|---|---|
| ![CVE table with KEV join](docs/screenshots/vulnerabilities.png) | ![IOC feeds](docs/screenshots/threat-intel.png) |

| Data Breaches | 3D Globe & Trends |
|---|---|
| ![HIBP breach catalog](docs/screenshots/breaches.png) | *3D globe view with the same live signals* |

## ✨ Features

### 📡 Exposure Scan (`/recon`)
- **Your domain as an attacker sees it**: enter a domain and get, in one
  passive pass with no API keys, the hostnames exposed by Certificate
  Transparency logs, an SPF/DMARC/DNSSEC/CAA grade, an edge security-header
  grade, and the edge products your servers advertise, joined with CISA KEV
  ("your edge runs F5 BIG-IP: 20 exploited CVEs, 6 used by ransomware").
- **Add to my stack** turns a finding into a Stack Watch alert; **Copy report**
  gives a Markdown write-up.
- Runs as a Cloudflare Pages Function (`functions/api/recon.js`). On other
  static hosts the page explains that the backend isn't available.

### 🗂️ CVE Dossier (`/cve/CVE-…`)
Everything about one CVE on one shareable page: CVSS and CWE from NVD, whether it's **exploited in the wild** (CISA KEV, ransomware use, the BOD 22-01 due date), how likely it is to be exploited (EPSS percentile), affected products (one click adds them to Stack Watch), affected open-source packages and their **fixed versions** (OSV.dev), and references with exploits and patches listed first. Type any CVE id into the command palette (`Ctrl K`) to jump straight there. Example: [CVE-2021-44228](https://thor.packetghost.tech/cve/CVE-2021-44228).

### 📦 Dependency Scan (`/deps`)
Drop a `package-lock.json`, `requirements.txt`, `go.sum`, `Cargo.lock`, `Gemfile.lock`, `composer.lock`, `Pipfile.lock` or a CycloneDX/SPDX SBOM onto the page. Thor checks every package against [OSV.dev](https://osv.dev), then ranks the results the way an attacker would pick them: **exploited in the wild (CISA KEV) first, then likely next (EPSS)**, then severity, each with the version to upgrade to. A scanner tells you that you have 80 CVEs; Thor tells you which 2 are being used against people right now. The file is parsed in your browser and only package names and versions are sent.

### 📅 Subscribe to your stack
On **Stack Watch**, copy a **Calendar** or **RSS** link. Your calendar app then always shows the CISA patch deadline (with a reminder the day before) for every exploited CVE that touches your products, and your feed reader or Slack channel (`/feed subscribe <url>`) gets each new one as it lands. There's no account, and the stack list lives only in the URL:

```
webcal://thor.packetghost.tech/watch/kev.ics?stack=fortinet,citrix netscaler,microsoft exchange
https://thor.packetghost.tech/watch/kev.rss?stack=ivanti,palo alto networks pan-os
```

### 📺 SOC wall / TV mode
Open [`/tv`](https://thor.packetghost.tech/tv) on the office screen: a chrome-less view that cycles every 20 s through the live threat map, the Threat Pressure Index, what was exploited this week, the 12-month KEV pulse and active botnet C2 families, with a live KEV/C2 ticker. `←/→` changes slide, `Space` pauses, `F` goes fullscreen, `Esc` exits.

## 🎯 Priority (`/priority`)
- **SSVC patch queue** — recent KEV entries and fresh NVD CVEs merged and ranked
  **Act → Attend → Track\* → Track** (then overdue, EPSS, CVSS), modelled on the
  CISA SSVC tree:
  - *Exploitation* — `active` if in CISA KEV, `PoC` if FIRST EPSS ≥ 10%
  - *Automatable* — `AV:N/AC:L/PR:N/UI:N` from the CVSS v2/v3/v4 vector
  - *Technical impact* — `total` when confidentiality and integrity are High
  - *Mission* — `high` when it matches your Stack Watch list
- **Decision path** — expand any row to see all four questions, every possible
  answer, the one chosen and the evidence behind it; answers inferred from the
  description (no vector yet) are flagged
- **EPSS** — FIRST exploit-probability for every row, with percentile
- **Deadlines → calendar** — upcoming Act/Attend KEV due dates as an `.ics` file
  with a reminder the day before; CSV export of the queue
- **Remediation tracker** — per-CVE status (Investigating, Patching, Patched,
  Mitigated, Risk accepted, Not affected) and notes; resolved items leave the
  queue, the Act badge, the calendar and the SITREP
- **ATT&CK chips** — the exploitation → impact techniques for every CVE
- **EPSS movers** — CVEs whose EPSS rose since the previous day, flagged above
  the queue and in the EPSS column
- "Act" count badge on the tab, visible from every page

### 🏢 Vendors (`/vendors`)
- Every CISA KEV entry rolled up per vendor: 12-month / 90-day / all-time
  counts, a 24-month sparkline, trend vs. the prior 90 days, ransomware share
- Sort by volume, acceleration or ransomware; expand for the product breakdown
  and latest entries; your stack's vendors are marked

### 🧭 Brief (`/brief`)
- **Threat Pressure Index** — 0–100 from five saturating factors (new KEV in 7d,
  ransomware-linked KEV in 30d, CVSS 9+ CVEs, remote/no-auth/no-click CVEs,
  active C2), with a per-factor breakdown
- **Since your last visit** — new KEV entries, new CVEs, new and offline C2,
  and the pressure delta (a "visit" starts after 30 minutes away)
- **SITREP** — one-click Markdown situation report: bottom line, your stack,
  KEV added this week, deadlines in the next 7 days, critical CVEs, C2 by family,
  and an **SSVC: Act** table
- **KEV pulse** — a year of CISA KEV additions as a calendar heatmap
  (ransomware-linked days outlined), click a day to list it; busiest day,
  longest quiet run and the weekday profile alongside
- **ATT&CK matrix** — what the last 90 days of exploitation hand attackers,
  tactic by tactic; **My coverage** mode marks the techniques your detections
  cover and reports weighted coverage and the biggest gap
- **Print / PDF** — an ink-friendly printable brief

### 🧱 Stack Watch (`/stack`)
- List what you run (`fortinet fortios`, `citrix`, `microsoft exchange`…) or use
  presets; matched against the **entire** CISA KEV catalog and the NVD window
- Each item ranked *Act now / Exposed / History / Quiet* with overdue and
  ransomware counts; expand for the matching KEVs and new CVEs
- **Stack alerts** — in-app (and optional desktop) notification when a new KEV
  hits your stack, plus **deadline reminders** two days before an unresolved
  item's due date; an *act now* badge on the nav from any page
- **Share link** — send your stack to a teammate in the URL fragment (never
  sent to a server); they get a merge / replace prompt
- **Deadlines → calendar** (`.ics`)
- Stored only in your browser

### 🔬 Triage (`/triage`)
- Paste logs, emails, advisories or chat — extracts IPv4, URLs, domains, CVE
  ids, MD5/SHA1/SHA256, re-fanging `hxxps[://]`, `[.]`, `(.)`, `[dot]`, `[@]`
- Verdicts: **malicious** (Feodo C2, OpenPhish URL), **exploited** (CISA KEV),
  **suspicious** (DShield attacker, phishing host), **known CVE**, **internal**
  (RFC1918/CGNAT/loopback), **no match**
- **Offline heuristics** for hosts the feeds don't know: look-alike /
  typosquat / combo-squat brand domains, punycode, and DGA-style names
- **Pivots** — one-click AbuseIPDB, GreyNoise, Shodan, urlscan, crt.sh,
  VirusTotal, MalwareBazaar and NVD lookups per indicator
- Copy hits (defanged), download a CSV report, or turn the hits into **Sigma**
  / **Suricata** rules; nothing pasted leaves the browser

### 🗺️ Live Threat Map
- Real-time threat signals on an interactive SVG world map (zoom/pan)
- Geolocated C2 servers and attack sources (ipwho.is, cached 7 days)
- KEV/CVE "global threat pressure" scatter — vulnerability exposure is worldwide
- Severity-pulsed markers tied to CVSS bands (Low → Critical)
- Clickable markers with detail panels (CVSS, ASN, country, source links)
- **3D globe view** with the same live signals
- Auto-refresh loop with configurable interval

### 🛡️ Vulnerability Intelligence
- **NVD CVE feed** — recent CVEs with CVSS v3.1 scores, vectors, vendors, CWE IDs
- **CISA KEV catalog** — known exploited vulnerabilities with ransomware-campaign
  flags, required actions, and federal remediation due dates
- **KEV ↔ CVE join** — every CVE row shows whether it's actively exploited
- Filter by severity, vendor, or CVE id
- **Click any CVE** for a plain-English CVSS decoding ("Remotely exploitable
  without authentication and with no user interaction — full compromise"),
  CWE, references and KEV required action
- **KEV remediation tracker** — overdue / due-within-7-days / ransomware views
  built on the CISA BOD 22-01 due dates, with per-card "Nd overdue" status
- **Vendor exposure** — vendors ranked by actively-exploited CVEs (and how
  many are tied to ransomware); click one to filter the CVE table

### 📡 Threat Intel Feeds
- **Feodo Tracker** — botnet command-and-control servers (malware family per IP)
- **DShield/SANS** — top network attack sources with attack counts
- **OpenPhish** — live phishing URL feed
- **ISC threat level strip** — current internet storm condition
- Copy-as-IOC — one click to copy any indicator
- **Defang toggle** (`hxxps[://]host[.]tld`, `1[.]2[.]3[.]4`) on by default, plus
  **Copy all** for the current view — safe to paste into tickets and chat

### 💥 Data Breaches
- **HaveIBeenPwned catalog** — 1,000+ breaches with exposed-account counts
- Sensitive/verified badges and data-class chips
- Filter by breach name, domain, sensitivity, or verification status

### 📊 Trends, Alerts & Export
- Category/severity distributions, CVSS bands, 24-hour signal timeline
- Toast notifications for new high-severity signals (configurable threshold)
- Optional audio alerts for critical events
- Export to JSON/CSV, KEV catalog, IOC list, or a firewall-ready **IP blocklist**
- **Detection formats** — Suricata `alert` rules for C2/attacker IPs, **Sigma**
  rules (C2 connections, attacker traffic, phishing hosts — convert with
  `sigma-cli` to Splunk/Elastic/Sentinel) and a **STIX 2.1** indicator bundle
  for TIPs/MISP

### ⌨️ Analyst ergonomics
- **Command palette** — `Ctrl/⌘+K` searches pages, actions, every CVE in the NVD
  window and the full KEV catalog, and every live IOC; Enter jumps straight to it
- **Workspace backup** — export / restore your stack, remediation notes,
  coverage and settings as one validated JSON file (Settings)
- Keyboard shortcuts — `1`–`9` pages, `/` search, `r` refresh, `e` export,
  `,` settings, `?` cheat sheet, `Esc` close
- Feed health in the footer — a status dot per source and a `Feeds N/6` summary
- Stalled feeds time out (20s) instead of blocking the dashboard

## 🚀 Quick start

**Just want to use it?** Open **[thor.packetghost.tech](https://thor.packetghost.tech)**: nothing to install. Every push to `main` deploys there automatically (Cloudflare Pages).

**Prerequisites:** Node.js 22.22+, npm

```bash
git clone https://github.com/Dev-Lahrani/Thor.git
cd Thor
npm install
npm run dev
```

Open **http://localhost:5173** — that's it. 🎉

### Production build

```bash
npm run build
npm run preview
```

## 📖 Usage

### Navigation

| Route | Page |
|---|---|
| `/` | **Map** — the main live threat dashboard |
| `/vulnerabilities` | **Vulns** — CVE table + KEV cards |
| `/threat-intel` | **Intel** — C2 / attacker / phishing IOC feeds |
| `/breaches` | **Breaches** — HIBP breach catalog |
| `/triage` | **Triage** — paste text, extract + match indicators |
| `/stack` | **Stack** — your products vs. KEV/NVD, with alerts |
| `/brief` | **Brief** — pressure index, KEV pulse, since-last-visit, SITREP |
| `/priority` | **Priority** — SSVC decisions, EPSS, remediation tracker |
| `/vendors` | **Vendors** — KEV scorecards per vendor |

### Toolbar controls

| Button | Function |
|--------|----------|
| ⏱ / ☰ | Toggle list vs. timeline sidebar |
| 🌍 | Open 3D globe view |
| 📈 | Open threat trends dashboard |
| 📊 | Toggle stats overlay |
| 📤 | Export data (JSON / CSV / blocklist / Suricata / Sigma / STIX 2.1) |
| ⚙️ | Settings (notifications, refresh interval) |

### Keyboard shortcuts

| Key | Action |
|-----|--------|
| `1` `2` `3` `4` | Map / Vulns / Intel / Breaches |
| `5` `6` `7` `8` `9` | Triage / Stack / Brief / Priority / Vendors |
| `Ctrl/⌘` `K` | Command palette — search everything |
| `/` | Focus the page's search or filter box |
| `r` | Refresh all feeds |
| `e` | Export dialog |
| `,` | Settings |
| `?` | Show the shortcut sheet |
| `Esc` | Close the top dialog, or clear the selected signal |

Shortcuts are ignored while typing and when Ctrl/Cmd/Alt is held (except `Ctrl/⌘+K`).

### Searching

The search bar finds CVE ids, vendors, IPs, domains, and breaches. Selecting a
CVE opens its NVD entry; a breach opens its HIBP page; an IOC jumps to its row
on the Intel page. Share any selected signal with its `?event=` deep link.

## 🔌 Data sources

Thor runs entirely client-side on **free, no-API-key-required** feeds:

| Source | Data | Cache |
|--------|------|-------|
| [NIST NVD](https://nvd.nist.gov/) | CVE records (3-day window) | 15 min |
| [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | Actively exploited vulns (180-day window) | 30 min |
| [abuse.ch Feodo Tracker](https://feodotracker.abuse.ch/) | Botnet C2 servers | 30 min |
| [DShield/ISC](https://isc.sans.edu/) | Attack sources + threat level | 60 min |
| [OpenPhish](https://openphish.com/) | Phishing URLs | 30 min |
| [HaveIBeenPwned](https://haveibeenpwned.com/) | Public breach catalog | 6 h |
| [FIRST EPSS](https://www.first.org/epss/) | Exploit probability per CVE | 6 h |
| [ipwho.is](https://ipwho.is/) | IOC geolocation | 7-day localStorage |

Feeds without CORS headers (CISA KEV, Feodo) are fetched from a same-origin
proxy when one is available (the Vite dev/preview server, or the Cloudflare
Pages Functions in `functions/feeds/`), otherwise through a public read relay
with a direct-fetch fallback, and a per-feed status banner tells you when
something is degraded. No data ever leaves your browser.

> ℹ️ KEV and recent-CVE map markers use deterministic hash-scatter positions
> (marked with dashed strokes and an "approx" badge) — vulnerabilities have no
> physical location, so these visualize *global pressure* rather than geography.

## 🏗️ Project structure

```
src/
├── components/        # ThreatMap, Sidebar, ExportModal, Globe3D, charts…
├── context/
│   └── ThreatContext.tsx   # Shared state: feeds, filters, notifications
├── hooks/             # shortcuts, stack / remediation / coverage stores, alerts
├── pages/             # Map, Vulns, Intel, Breaches, Triage, Stack, Brief,
│                      #   Priority, Vendors
├── services/
│   └── api.ts         # Feed layer: NVD, KEV, EPSS, Feodo, DShield, OpenPhish, HIBP
├── types/             # TypeScript types
├── utils/             # pure, unit-tested logic: triage, stack, pressure,
│                      #   ssvc, attack, coverage, remediation, vendors,
│                      #   lookalike, dga, pivots, epssHistory, workspace,
│                      #   sitrep, snapshot, pulse, palette, ics, cvss, kev,
│                      #   ioc, csv, shortcuts
└── main.tsx           # Routes + provider
```

Deeper dives live in [`docs/`](docs/): [architecture](docs/architecture.md),
[API reference](docs/api-reference.md), [components](docs/components.md),
[customization](docs/customization.md), and
[troubleshooting](docs/troubleshooting.md).

## 🛠️ Tech stack

| Technology | Purpose |
|------------|---------|
| **React 19** | UI framework |
| **TypeScript** (strict) | Type safety |
| **Vite 8 (Rolldown)** | Build tool |
| **Tailwind CSS v4** | Styling |
| **Three.js** + @react-three/fiber | 3D globe |
| **Recharts** | Data visualization |
| **Vitest** | Unit testing |
| **React Router** | Navigation |

## 🧪 Development

```bash
npm run dev         # start dev server
npm run lint        # ESLint
npm test            # Vitest unit tests
npm run test:watch  # tests in watch mode
npm run build       # typecheck + production build
```

CI runs lint + tests + build on every push and PR.

## 🤝 Contributing

Contributions are **welcome and celebrated** — code, docs, design, ideas, bug
reports. See [CONTRIBUTING.md](CONTRIBUTING.md) to get started, check
[good first issues](https://github.com/Dev-Lahrani/Thor/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22),
and browse the [ROADMAP](ROADMAP.md) to see where the project is heading.

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) and
[security policy](SECURITY.md) before participating.

<a href="https://github.com/Dev-Lahrani/Thor/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=Dev-Lahrani/Thor" alt="Contributors" />
</a>

## ⭐ Support the project

If Thor is useful to you, a **star** helps others discover it:

<div align="center">

[![Star History Chart](https://api.star-history.com/svg?repos=Dev-Lahrani/Thor&type=Date)](https://star-history.com/#Dev-Lahrani/Thor&Date)

</div>

## 📄 License

[MIT](LICENSE) — free to use, modify, and self-host. © Dev Lahrani

## 🙏 Acknowledgments

- **CISA** — Known Exploited Vulnerabilities catalog
- **NIST** — National Vulnerability Database
- **abuse.ch**, **DShield/ISC**, **OpenPhish** — IOC feeds
- **HaveIBeenPwned** — breach catalog
- **Three.js & Recharts** communities — visualization tooling

---

<div align="center">

**⚡ Cyber threat intelligence, live and key-free. ⚡**

Made with ⚡ by [Dev Lahrani](https://github.com/Dev-Lahrani)

</div>
