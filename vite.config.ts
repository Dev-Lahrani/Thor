import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Same-origin proxies for feeds that send no CORS headers. Used by the dev
// server and `vite preview`, so no third-party relay sees these requests.
// Production static hosts fall back to the public relay (see services/api.ts).
const feedProxy = {
  '/feeds/kev': {
    target: 'https://www.cisa.gov',
    changeOrigin: true,
    rewrite: () => '/sites/default/files/feeds/known_exploited_vulnerabilities.json',
  },
  '/feeds/feodo': {
    target: 'https://feodotracker.abuse.ch',
    changeOrigin: true,
    rewrite: () => '/downloads/ipblocklist.json',
  },
}

// Content-Security-Policy for production builds. Every origin Thor talks to
// is listed explicitly; no inline or remote scripts, no eval, no plugins,
// no framing targets. (Dev mode is excluded — Vite's HMR needs inline script.)
// frame-ancestors can't be set from a <meta> tag: send it as a header too
// (see SECURITY.md).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "media-src data:",
  [
    "connect-src 'self'",
    'https://services.nvd.nist.gov',
    'https://www.cisa.gov',
    'https://feodotracker.abuse.ch',
    'https://r.jina.ai',
    'https://isc.sans.edu',
    'https://raw.githubusercontent.com',
    'https://haveibeenpwned.com',
    'https://ipwho.is',
    'https://api.first.org',
  ].join(' '),
  "object-src 'none'",
  // DOM XSS sinks (innerHTML, eval, script src…) refuse plain strings. Thor
  // never uses them, so no policy is defined: any future use fails closed.
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "worker-src 'none'",
  "manifest-src 'self'",
  'upgrade-insecure-requests',
].join('; ')

function securityHeaders(): Plugin {
  return {
    name: 'thor-security-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
        // Pivot links and feed requests shouldn't leak which dashboard/page sent them
        { tag: 'meta', attrs: { name: 'referrer', content: 'no-referrer' }, injectTo: 'head-prepend' },
      ],
    },
  }
}

// https://vite.dev/config/
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

export default defineConfig({
  plugins: [react(), tailwindcss(), securityHeaders()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  // The only chunk over 500 kB is the lazily-loaded 3D globe (three.js),
  // fetched when the globe is first opened — not part of the initial load.
  build: { chunkSizeWarningLimit: 1000 },
  server: { proxy: feedProxy },
  preview: { proxy: feedProxy },
})
