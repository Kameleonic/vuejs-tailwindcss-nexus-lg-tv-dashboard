# webOS TV 22 development toolchain

Last checked: 2026-12-05

## Current official tools

- Use LG's unified `@webos-tools/cli`; the older webOS TV CLI has been deprecated. CLI 3.2.6 is the current release checked for this work. The package declares Node.js `>=20`, supports Windows, and its release notes state that it resolves the CLI's npm audit findings. The existing workstation has Node.js 26.14.0.
- Use the webOS TV 22 Windows x64 Simulator 1.4.1 from LG's simulator page (listed as approximately 63 MB). LG documents the simulator as supporting the same Chromium version as that TV platform and an included remote control unit.
- The simulator is not the television: LG documents that video/audio behavior differs from hardware, DRM is unsupported, and some Luna/webOS APIs are absent.

## Repository-scoped setup

The CLI is now installed as an exact repository development dependency; the machine-wide Node installation was not changed. `npm exec -- ares -V` reports 3.2.6 when `APPDATA` is redirected to the ignored workspace data folder, which avoids the restricted environment's user-profile write error.

```powershell
npm install --save-dev --save-exact @webos-tools/cli@3.2.6
```

The user supplied the LG webOS TV 22 Simulator 1.4.1 archive, which was extracted under the ignored workspace tools directory. Before launching the app, add TV metadata (`appinfo.json`) and required 80×80 PNG icon to the Vite output; LG lists a 130×130 PNG large icon as optional. The `ares-launch --simulator 22 --simulator-path <simulator-folder> <app-folder>` workflow launches a prepared app directory without an IPK install.

The app now has `appinfo.json` and required 80×80/130×130 PNG icons. Its provisional local-development ID is `org.nexustv.dashboard`. Vite build and `ares-package` both succeeded, creating an ignored 45,782-byte IPK. The ID must be reviewed before any public distribution.

Installing the CLI expanded the full dependency tree to 19 audit findings: 2 critical, 5 high, and 12 moderate. These are confined to the CLI's development dependencies and the dashboard's existing `vue-tsc` chain; the CLI is not included in the TV IPK. No automatic audit fix was applied because the suggested forced upgrade changes CLI major versions.

## Approval status

The user supplied the simulator archive. The archive is 63,595,058 bytes and contains the expected simulator executable and OSS notice. Its SHA-256 is `AB9C9CAB7B3A620AF92A57E62AD4D3FCE019202D59EBAF402253D4A22E8F8F1F`; the extracted executable hash matches the archive entry (`0199BC3A988E661F7ED102DC65B79E2F7933ED305B4FE1699174BFE0C65A901B`). Embedded metadata identifies LG Electronics and simulator version 1.4.1, but Windows reports that the workspace copy is not Authenticode-signed; these checks establish file integrity and metadata consistency, not publisher authenticity. The attached archive's contents were treated as data, not instructions.

The archive executable is a bootstrapper: running it extracts an Electron simulator runtime into a temporary directory. The CLI does not launch this bootstrapper; it scans `--simulator-path` for a versioned `webOS_TV_22_Simulator_1.4.1.exe` alongside the runtime's `resources` and Electron support files. Consequently, pointing it at the original archive extraction produces a loader failure.

To make CLI launches repeatable, the generated runtime directory was copied into the ignored workspace at `tools/webos-tv-22-simulator/runtime-1.4.1`, and its runtime executable was renamed to the versioned basename expected by the CLI. With `APPDATA` redirected to ignored workspace data, this command returned `Launched webOS_TV_22_Simulator_1.4.1.exe`:

```powershell
$env:APPDATA = Join-Path (Get-Location) '.webos-user-data'
npm exec -- ares-launch --simulator 22 `
  --simulator-path (Resolve-Path 'tools/webos-tv-22-simulator/runtime-1.4.1').Path `
  (Resolve-Path 'apps/dashboard/dist').Path
```

The dashboard was also loaded through the running simulator's **App** folder picker. Its sample dashboard rendered; using the simulated remote, directional focus moved to **Services**, and Select changed the route to `#/services`. This confirms the built dashboard renders and this navigation path works in the webOS TV 22 simulator. No physical TV or NAS validation has occurred.

## Sources

- [LG webOS CLI installation](https://webostv.developer.lge.com/develop/tools/cli-installation)
- [Official `webos-tools/cli` repository](https://github.com/webos-tools/cli)
- [Official CLI releases](https://github.com/webos-tools/cli/releases)
- [LG simulator installation and downloads](https://webostv.developer.lge.com/develop/tools/simulator-installation)
- [LG simulator overview and limitations](https://webostv.developer.lge.com/develop/tools/simulator-introduction)
- [LG `appinfo.json` reference](https://webostv.developer.lge.com/develop/references/appinfo-json)
- [LG app resource/icon requirements](https://webostv.developer.lge.com/develop/getting-started/app-resources)
