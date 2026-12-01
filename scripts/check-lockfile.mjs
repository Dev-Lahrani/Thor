#!/usr/bin/env node
// Lockfile integrity guard (run in CI before `npm ci`).
// A tampered package-lock.json can point a dependency's `resolved` URL at an
// attacker-controlled host or a git/tarball URL, or drop its integrity hash;
// `npm ci` would install it as-is. Fail unless every installed package
// resolves over HTTPS from the public npm registry with a sha512 integrity.
import { readFileSync } from 'node:fs';

const ALLOWED_HOST = 'registry.npmjs.org';
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const problems = [];

if (lock.lockfileVersion < 2) problems.push(`lockfileVersion ${lock.lockfileVersion} is too old to verify`);

const packages = lock.packages ?? {};

/** The package whose tarball contains a bundled dependency at `path`. */
function bundleOwner(path) {
  const cut = path.lastIndexOf('/node_modules/');
  return cut > 0 ? path.slice(0, cut) : null;
}

/** True if `path` is a registry package with a sha512 integrity (the check below). */
function verifiedFromRegistry(path) {
  const pkg = packages[path];
  if (!pkg || !pkg.resolved || typeof pkg.integrity !== 'string') return false;
  try {
    const u = new URL(pkg.resolved);
    return u.protocol === 'https:' && u.hostname === ALLOWED_HOST && /^sha512-/.test(pkg.integrity);
  } catch {
    return false;
  }
}

for (const [path, pkg] of Object.entries(packages)) {
  if (path === '' || pkg.link) continue; // the root project / workspace links
  // bundleDependencies ship inside their owner's tarball and have no URL of
  // their own; they're trusted only if that owner is itself verified (so
  // marking an arbitrary entry `inBundle` can't bypass the check).
  if (pkg.inBundle === true) {
    let owner = bundleOwner(path);
    while (owner && packages[owner]?.inBundle === true) owner = bundleOwner(owner);
    if (!owner || !verifiedFromRegistry(owner)) problems.push(`${path}: inBundle, but its owning package is not a verified registry tarball`);
    continue;
  }
  const { resolved, integrity } = pkg;
  if (!resolved) {
    problems.push(`${path}: no "resolved" URL`);
    continue;
  }
  let url;
  try {
    url = new URL(resolved);
  } catch {
    problems.push(`${path}: unparseable resolved URL ${resolved}`);
    continue;
  }
  if (url.protocol !== 'https:' || url.hostname !== ALLOWED_HOST) {
    problems.push(`${path}: resolved from ${url.protocol}//${url.hostname} (only https://${ALLOWED_HOST} is allowed)`);
  }
  if (typeof integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]+={0,2}$/.test(integrity)) {
    problems.push(`${path}: missing or weak integrity (${integrity ?? 'none'})`);
  }
}

if (problems.length) {
  console.error(`Lockfile check failed (${problems.length}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
const bundled = Object.values(packages).filter(p => p.inBundle === true).length;
console.log(`Lockfile OK: ${Object.keys(packages).length - 1} packages, all https://${ALLOWED_HOST} with sha512 integrity${bundled ? ` (${bundled} bundled inside verified tarballs)` : ''}.`);
