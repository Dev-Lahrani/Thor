Cloudflare Pages Functions. Keep this folder to plain `.js` route files and
`_`-prefixed helpers: wrangler bundles every `.ts` here (`.d.ts` included), so
type stubs for tests live in `../typings/functions/` (see `rootDirs` in
tsconfig.app.json).
