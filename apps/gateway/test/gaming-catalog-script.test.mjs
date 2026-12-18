import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { assignSunshineAppIds } from '../src/gaming.mjs';
import { buildCatalog, resolveSunshineImage, sunshineFileHash } from '../../../scripts/gaming-catalog-from-sunshine.mjs';

// Expected IDs were computed separately with Python zlib.crc32, hashlib.sha256 and ctypes.c_int32,
// applying the rule read from Sunshine's process.cpp (calculate_app_id, validate_app_image_path,
// calculate_sha256). They check this implementation against that rule, not against a running Sunshine;
// GS-5 confirms on the device that each tile opens the right game.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('abc')]);
const script = fileURLToPath(new URL('../../../scripts/gaming-catalog-from-sunshine.mjs', import.meta.url));
let assets;
let badAssets;
let emptyAssets;

before(() => {
  assets = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sunshine-assets-'));
  fs.writeFileSync(path.join(assets, 'steam.png'), PNG);
  fs.writeFileSync(path.join(assets, 'fake.png'), 'not a png');
  fs.writeFileSync(path.join(assets, 'upper.PNG'), PNG);
  badAssets = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sunshine-bad-'));
  fs.writeFileSync(path.join(badAssets, 'steam.png'), 'not a png');
  emptyAssets = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sunshine-empty-'));
});

after(() => {
  for (const dir of [assets, badAssets, emptyAssets]) fs.rmSync(dir, { recursive: true, force: true });
});

describe('Sunshine app ID assignment', () => {
  it('hashes name plus image and appends the position only on a collision', () => {
    const ids = assignSunshineAppIds([{ name: 'Hades II' }, { name: 'Other', imageSha256: '6c3e3f3d8b0b4d4b' }, { name: 'Hades II' }]);
    assert.deepEqual(ids, [525381883, 1090475041, 816170281]);
  });

  it('hashes a missing or unreadable file as empty content, like Sunshine', () => {
    assert.equal(sunshineFileHash(path.join(emptyAssets, 'missing.png')), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('Sunshine image resolution', () => {
  it('follows Sunshine fallbacks for missing, non-PNG and invalid images', () => {
    assert.equal(resolveSunshineImage('', assets).file, null);
    assert.equal(resolveSunshineImage('cover.jpg', assets).file, null);
    assert.equal(resolveSunshineImage('fake.png', assets).file, null);
    assert.equal(resolveSunshineImage('upper.PNG', assets).file, path.join(assets, 'upper.PNG'));
    assert.equal(resolveSunshineImage('covers/x.png', assets).unresolved, true);
    assert.equal(resolveSunshineImage(path.join(assets, 'missing.png'), assets).file, null);
  });

  it('takes the legacy ./assets/steam.png value without checking it, like Sunshine', () => {
    assert.equal(resolveSunshineImage('./assets/steam.png', badAssets).file, path.join(badAssets, 'steam.png'));
    assert.equal(resolveSunshineImage('./assets/steam.png', emptyAssets).file, path.join(emptyAssets, 'steam.png'));
  });
});

describe('catalogue draft from apps.json', () => {
  it('matches Sunshine IDs, skips Desktop and never copies commands or paths', () => {
    const doc = {
      env: {},
      apps: [
        { name: 'Desktop', 'image-path': 'desktop.png' },
        { name: 'Steam Big Picture', 'image-path': 'steam.png', detached: ['steam://open/bigpicture'] },
        { name: 'Hades II', detached: ['steam://rungameid/1145350'] },
        { name: 'Hades II', cmd: 'C:\\Games\\secret.exe' },
      ],
    };
    const { catalog, warnings } = buildCatalog(doc, assets);
    assert.deepEqual(catalog.games, [
      { id: 'steam-big-picture', title: 'Steam Big Picture', sunshineAppId: 181765561 },
      { id: 'hades-ii', title: 'Hades II', sunshineAppId: 525381883 },
      { id: 'hades-ii-2', title: 'Hades II', sunshineAppId: 1201862079 }, // collision at position 3
    ]);
    assert.deepEqual(warnings, []);
    const text = JSON.stringify(catalog);
    for (const secret of ['steam://', 'secret.exe', 'C:\\', assets]) assert.ok(!text.includes(secret), secret);
  });

  it('hashes the legacy steam image even when it is invalid or missing', () => {
    const doc = { apps: [{ name: 'Steam Big Picture', 'image-path': './assets/steam.png' }] };
    assert.equal(buildCatalog(doc, badAssets).catalog.games[0].sunshineAppId, 409299800);
    assert.equal(buildCatalog(doc, emptyAssets).catalog.games[0].sunshineAppId, 316623403);
  });

  it('leaves out every app sharing a name with one whose image cannot be resolved', () => {
    const doc = { apps: [{ name: 'Hades II', 'image-path': 'covers/hades.png' }, { name: 'Hades II' }, { name: 'Halo' }] };
    const { catalog, warnings } = buildCatalog(doc, assets);
    assert.deepEqual(catalog.games, [{ id: 'halo', title: 'Halo', sunshineAppId: 582244027 }]);
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /^App 1 skipped/);
    assert.match(warnings[1], /^App 2 skipped/);
  });

  it('skips blank or control-character names with a warning, and refuses variable names', () => {
    const { catalog, warnings } = buildCatalog({ apps: [{ name: '  ' }, { name: 'Tab\there' }, { name: 'Halo' }] }, assets);
    assert.deepEqual(catalog.games.map((g) => g.title), ['Halo']);
    assert.deepEqual(warnings.map((w) => w.slice(0, 13)), ['App 1 skipped', 'App 2 skipped']);
    assert.throws(() => buildCatalog({ apps: [{ name: '$(GAME)' }, { name: 'Halo' }] }, assets), /App 1 has a name built from variables/);
    assert.throws(() => buildCatalog({}, assets), /apps/);
  });

  it('runs as a CLI: strips a BOM, creates the output folder, hides paths on failure', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-sunshine-cli-'));
    try {
      const apps = path.join(dir, 'apps.json');
      fs.writeFileSync(apps, `\uFEFF${JSON.stringify({ apps: [{ name: 'Halo' }] })}`);
      const out = path.join(dir, 'new', 'folder', 'games.json');
      execFileSync(process.execPath, [script, '--apps', apps, '--assets', assets, '--out', out], { stdio: 'pipe' });
      assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')).games, [{ id: 'halo', title: 'Halo', sunshineAppId: 582244027 }]);

      const missing = path.join(dir, 'private-name', 'apps.json');
      let stderr = '';
      try {
        execFileSync(process.execPath, [script, '--apps', missing, '--assets', assets], { stdio: 'pipe' });
      } catch (error) {
        stderr = String(error.stderr);
      }
      assert.match(stderr, /apps\.json was not found/);
      assert.ok(!stderr.includes('private-name'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
