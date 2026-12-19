#!/usr/bin/env node
// Builds a draft Nexus gaming catalogue (ADR 0013) from Sunshine's apps.json on the PC.
//
// Read-only: it reads app names and image paths, hashes PNG images the same way Sunshine does,
// and writes a catalogue with matching sunshineAppId values. It never prints or copies commands,
// working directories, environment values or file paths. Review the draft before using it.
//
//   node scripts/gaming-catalog-from-sunshine.mjs --out games.json
//   node scripts/gaming-catalog-from-sunshine.mjs --apps "D:\Sunshine\config\apps.json" --assets "D:\Sunshine\assets" --out games.json

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assignSunshineAppIds, GAME_ID_PATTERN, parseCatalog } from '../apps/gateway/src/gaming.mjs';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_APPS_BYTES = 1024 * 1024;
const programFiles = process.env.ProgramFiles || 'C:\\Program Files';

function readArgs(argv) {
  const args = { apps: join(programFiles, 'Sunshine', 'config', 'apps.json'), assets: join(programFiles, 'Sunshine', 'assets'), out: null, skip: ['Desktop'] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === '--apps' && value) args.apps = value;
    else if (flag === '--assets' && value) args.assets = value;
    else if (flag === '--out' && value) args.out = value;
    else if (flag === '--keep-desktop') { args.skip = []; continue; }
    else throw new Error(`Unknown or incomplete option: ${flag}`);
    i += 1;
  }
  return args;
}

function isPng(path) {
  try {
    return statSync(path).isFile() && readFileSync(path).subarray(0, 8).equals(PNG_SIGNATURE);
  } catch {
    return false;
  }
}

/**
 * Mirrors Sunshine `validate_app_image_path`: returns the image file Sunshine would hash, or null
 * when Sunshine falls back to its default box art (which is not hashed).
 * `unresolved` is true when the image may exist relative to Sunshine's own working directory,
 * which this script cannot know.
 */
export function resolveSunshineImage(imagePath, assetsDir) {
  if (!imagePath) return { file: null, unresolved: false };
  if (extname(imagePath).toLowerCase() !== '.png') return { file: null, unresolved: false };
  const inAssets = join(assetsDir, imagePath);
  if (existsSync(inAssets)) return { file: isPng(inAssets) ? inAssets : null, unresolved: false };
  // Sunshine returns its bundled steam.png for this legacy value without checking it exists or is a PNG.
  if (imagePath === './assets/steam.png') return { file: join(assetsDir, 'steam.png'), unresolved: false };
  if (!isAbsolute(imagePath)) return { file: null, unresolved: true };
  if (!existsSync(imagePath)) return { file: null, unresolved: false };
  return { file: isPng(imagePath) ? imagePath : null, unresolved: false };
}

function slugFor(name, taken) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').slice(0, 44).replace(/^-+|-+$/g, '') || 'game';
  let slug = base;
  for (let n = 2; taken.has(slug) || !GAME_ID_PATTERN.test(slug); n += 1) slug = `${base}-${n}`;
  taken.add(slug);
  return slug;
}

/**
 * @param {unknown} doc parsed apps.json
 * @param {string} assetsDir
 * @param {string[]} skip app names to leave out
 */
// Sunshine streams the file into SHA-256 and stops at the first failed read, so a missing or
// unreadable file hashes as empty content.
export function sunshineFileHash(file) {
  let data = Buffer.alloc(0);
  try {
    data = readFileSync(file);
  } catch {
    // keep empty content
  }
  return createHash('sha256').update(data).digest('hex');
}

const TITLE_OK = /^[^\u0000-\u001f\u007f]{1,80}$/;

export function buildCatalog(doc, assetsDir, skip = ['Desktop'], hashFile = sunshineFileHash) {
  const apps = Array.isArray(doc?.apps) ? doc.apps : null;
  if (!apps) throw new Error('apps.json has no "apps" array.');
  const warnings = [];
  const resolved = apps.map((app, index) => {
    const name = typeof app?.name === 'string' ? app.name : '';
    // A name built from variables could equal any other name, so no ID in the list is certain.
    if (name.includes('$')) throw new Error(`App ${index + 1} has a name built from variables; rename it in Sunshine, then run this again.`);
    const imagePath = typeof app?.['image-path'] === 'string' ? app['image-path'] : '';
    const image = imagePath.includes('$') ? { file: null, unresolved: true } : resolveSunshineImage(imagePath, assetsDir);
    const imageSha256 = image.file ? hashFile(image.file) : '';
    return { index, name, imageSha256, unresolved: image.unresolved };
  });
  // IDs depend on every app's position, so assign them over the full list before skipping any.
  const ids = assignSunshineAppIds(resolved);
  // An image this script cannot resolve changes that app's ID, and through the collision rule
  // the IDs of other apps with the same name, so all of them are left out.
  const uncertainNames = new Set(resolved.filter((app) => app.unresolved).map((app) => app.name));
  const taken = new Set();
  const games = [];
  resolved.forEach((app, i) => {
    if (skip.includes(app.name)) return;
    const title = app.name.trim();
    if (!TITLE_OK.test(title)) {
      warnings.push(`App ${app.index + 1} skipped: its name is empty, longer than 80 characters or contains control characters.`);
      return;
    }
    if (uncertainNames.has(app.name)) {
      warnings.push(`App ${app.index + 1} skipped: it or another app with the same name has an image this script cannot resolve. Give it no image or an absolute PNG path in Sunshine, then run this again.`);
      return;
    }
    games.push({ id: slugFor(title, taken), title, sunshineAppId: ids[i] });
  });
  return { catalog: { version: 1, games }, warnings };
}

async function main() {
  const args = readArgs(process.argv.slice(2));
  let size;
  try {
    size = statSync(args.apps).size;
  } catch {
    throw new Error('apps.json was not found. Pass --apps with its location.');
  }
  if (size > MAX_APPS_BYTES) throw new Error('apps.json is larger than 1 MB.');
  let doc;
  try {
    // Strip a byte-order mark; Windows editors often add one.
    doc = JSON.parse(readFileSync(args.apps, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('apps.json is not valid JSON.');
  }
  if (!existsSync(args.assets)) console.warn('Sunshine assets folder not found; apps with built-in images may get the wrong ID. Pass --assets.');
  const { catalog, warnings } = buildCatalog(doc, args.assets, args.skip);
  for (const warning of warnings) console.warn(warning);
  parseCatalog(catalog, '.');
  const text = `${JSON.stringify(catalog, null, 2)}\n`;
  if (args.out) {
    // Written as UTF-8 on purpose: PowerShell's `>` would write UTF-16, which the gateway rejects.
    const out = resolve(args.out);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text, 'utf8');
    console.log(`Wrote ${catalog.games.length} game${catalog.games.length === 1 ? "" : "s"}. Review titles, add platform and art, then point NEXUS_GAMING_CATALOG_FILE at it.`);
  } else {
    process.stdout.write(text);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    // Our own messages are safe to show; system errors can carry file paths, so show only their code.
    const reason = error?.code && error.code !== 'catalog_invalid' ? `unexpected error (${error.code})` : error?.message ?? 'unexpected error';
    console.error(`Could not build the catalogue: ${reason}`);
    process.exitCode = 1;
  });
}
