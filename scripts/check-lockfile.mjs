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

for (const [path, pkg] of Object.entries(lock.packages ?? {})) {
  if (path === '' || pkg.link) continue; // the root project / workspace links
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
console.log(`Lockfile OK: ${Object.keys(lock.packages).length - 1} packages, all https://${ALLOWED_HOST} with sha512 integrity.`);
