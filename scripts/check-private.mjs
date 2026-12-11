#!/usr/bin/env node
// Privacy guard for a PUBLIC repository.
//
//   node scripts/check-private.mjs --staged   # pre-commit: checks what is about to be committed
//   node scripts/check-private.mjs --all      # CI: checks every tracked file
//
// Fails (exit 1) if:
//   1. A private-only path is tracked/staged (private/, CLAUDE.md, .env, ...),
//      even when forced in with `git add -f`.
//   2. File contents look like a credential (private keys, API tokens).
//   3. File contents contain a term from the local, git-ignored deny-list
//      `private/denylist.txt` (one term per line, case-insensitive, `#` comments).
//      Use it for your real name, email, address, etc. Only works locally —
//      the deny-list itself never leaves your machine.
//
// Zero dependencies on purpose: it must run before `npm install`.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const mode = process.argv.includes('--all') ? 'all' : 'staged';

/** Paths that must never be committed. Keep in sync with .gitignore. */
const FORBIDDEN_PATHS = [
  /^private\//,
  /(^|\/)CLAUDE(\.local)?\.md$/,
  /(^|\/)\.claude\/settings\.local\.json$/,
  /(^|\/)\.claude\/skills\//,
  /(^|\/)\.env(?!\.example$)(\..*)?$/,
  /\.private\./,
  /\.(pem|key|p12)$/,
];

/** High-confidence credential patterns (kept specific to avoid false positives). */
const SECRET_PATTERNS = [
  ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI-style API key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}/],
  ['Stripe secret key', /\b[sr]k_live_[A-Za-z0-9]{20,}/],
];

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function listFiles() {
  const out =
    mode === 'all'
      ? git(['ls-files', '-z'])
      : git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']);
  return out.split('\0').filter(Boolean);
}

function readContent(file) {
  try {
    // Staged mode reads the index (what will actually be committed), not the working tree.
    const buf =
      mode === 'all'
        ? readFileSync(file)
        : execFileSync('git', ['show', `:${file}`], { maxBuffer: 64 * 1024 * 1024 });
    if (buf.includes(0)) return null; // binary — skip content scan
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

function loadDenylist() {
  const path = 'private/denylist.txt';
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.toLowerCase());
}

const problems = [];
const denylist = loadDenylist();

for (const file of listFiles()) {
  if (FORBIDDEN_PATHS.some((re) => re.test(file))) {
    problems.push(`${file}: private-only path must not be committed`);
    continue;
  }
  const text = readContent(file);
  if (text === null) continue;
  for (const [label, re] of SECRET_PATTERNS) {
    if (re.test(text)) problems.push(`${file}: looks like it contains a ${label}`);
  }
  if (denylist.length) {
    const lower = text.toLowerCase();
    for (const term of denylist) {
      // Never echo the term itself — logs can be public too.
      if (lower.includes(term)) problems.push(`${file}: contains a term from private/denylist.txt`);
    }
  }
}

if (problems.length) {
  console.error('\n✖ Privacy check failed (this repository is PUBLIC):\n');
  for (const p of problems) console.error(`  • ${p}`);
  console.error(
    '\nMove private material into private/ (git-ignored), or unstage it with `git restore --staged <file>`.\n',
  );
  process.exit(1);
}

console.log(
  `✔ Privacy check passed (${mode}${denylist.length ? `, ${denylist.length} deny-list terms` : ''}).`,
);
