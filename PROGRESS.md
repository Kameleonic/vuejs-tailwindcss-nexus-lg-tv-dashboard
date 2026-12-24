## 2026-12-24 · December audit fixes (NEX-004 / ECO-20, ECO-30)

Fixes for the nine High findings of the December audit, plus idle ring listening, pairing safety, the status timeout and sample content. The report is `docs/ecosystem/audits/2026-12-nexus-audit.md` in DevSwarm. Behaviour changes are in the [changelog](CHANGELOG.md) and the amendment to [ADR 0003](docs/adr/0003-authenticated-doorbell-media-proxy.md).

Regression tests are in `audit-2026-12.test.mjs` (gateway), and `audit-2026-12.test.ts`, `screens.test.ts` and `fmp4-mse.test.ts` (dashboard). `screens.test.ts` mounts the real screens on a small fake page without layout, so how the ring banner looks over a fullscreen channel was checked in desktop Chrome, not by a test.

Known limit: no doorbell mode gives both ring alerts and live video yet. `eufy` reports rings without video; `bridge` shows video without rings. Doing both is separate, later work. Leaving Front Door on one screen also ends the live view on every other screen. If Front Door is open on two screens, either one may get the picture. The other says the camera isn't available until the first stops, leaves Front Door, or reaches the time limit (120 s by default).

For the later rings-and-video work: go2rtc must answer within the gateway's 5 s connect limit; in `eufy` mode a start that times out never sends a stop, and a stop sent while the connection is down is never sent again.

Not verified: the TV and its Back button, the webOS simulator, a real C31, the real Eufy service, the listener's battery cost, go2rtc's actual open ports, and anything over the network. The feed time limits are judgement values.

## 2026-12-20 · Synthwave layered 24s driving loop

Rebuilt the Synthwave wallpaper as a layered, 24-second exact loop (720 unique frames at 30 fps) with a clean starry sky plate (`synth-sky.png`), animated striped sun, two independent seamless mountain ridges (`synth-ridges.png`), 24-row perspective grid, four isolated roadside palm variants (`synth-palms.png`) with contact shadows and broken reflections, and the rear-view coupe (`cruiser.png`) with periodic suspension and grid-synced underglow. See [ADR 0012](docs/adr/0012-layered-ambience.md).

Verified in headless Chromium at 1920×1080 against the Vite preview build: Home, Customisation Studio (header, miniature Home preview, and theme card), and full-screen idle all rendered cleanly with readable coupe and white idle clock. Idle averaged 29.5–30 draws/s (mean interval 33.30 ms, p95 40.10 ms, max 56.80 ms; synchronous draw mean 0.388 ms, p95 0.60 ms; at 960×540 mean 0.355 ms, p95 0.50 ms, max 0.70 ms). Both Studio animation switches and `prefers-reduced-motion: reduce` stopped repeated draws (0 draws). Blocking the new layer PNGs fell back cleanly to `synthwave.png` with zero page errors. Exported a 24 s, 1920×1080, 30 fps WebM preview (720 frames, no UI or audio) and verified `rms(frame 720, frame 0) = 0` and continuous seam transitions (`rms(719, 0) = 19.31` vs `rms(0, 1) = 19.16`). 85/85 dashboard tests, `vue-tsc --noEmit`, and `vite build` passed (existing HLS chunk size warning remains). Physical LG webOS TV hardware performance, memory, and displayed cadence remain unverified.

## 2026-12-19 · Recent IPTV channels on Home

The guide remembers up to eight channels on the TV (`nexus.iptv.recent.v1`, ID, name and time only) once a channel's video first plays. Home shows the latest four under **Continue on IPTV** and the latest three at the top of Recent activity. Each links to `/tv/guide?channel=<id>`, which waits for the guide to load, clears the query and opens the player. A channel that is missing or not playable shows a message instead. No gateway route changed.

Desktop Chromium verified the Home row, the activity entries, the resume link opening the player with focus on Fullscreen, and the unavailable message, using seeded storage and a stubbed guide response. Recording after real playback was not exercised because the browser was not paired. An independent review returned accept with nits; its five suggestions were fixed and the resume decision is now a tested helper. Closing the guide player no longer drops focus to the page body: when the table re-fits its rows, the page follows the focused row, or the playing channel, and focus returns to that row. Typecheck, production build and 99 dashboard tests (11 new) passed. Physical TV rendering and remote input are pending.

## 2026-12-19 · Compact dashboard sidebar

The shared Nexus sidebar uses smaller icons, labels and row padding. The desktop logo stacks the Nexus mark above the wordmark. Desktop Chromium verified all 11 entries and directional focus at 720p and 1080p. At 1080p the rail measures 263 px, down from 344 px. The mobile navigation remains horizontal. Typecheck, production build and 88 dashboard tests passed. Physical TV rendering of this sidebar revision is pending.

## 2026-12-19 · IoT Home (NEX-004 / ECO-55)

IoT Home lists the Beko washer-dryer before setup and uses the paired gateway for read-only device status. A device mapping adds a new entry without changing the TV app. [ADR 0014](docs/adr/0014-iot-home.md)

Independent desktop Chromium checks with simulated readings covered the Beko countdown, a second generic device, stale and unconfigured states, pairing, directional focus, Back and the completion alert. Gateway tests cover the mapped entity boundary and unavailable readings.

The LG Developer Mode connection listed the existing Nexus app. Home Assistant responded on the workstation, and owner, core and integration onboarding steps were incomplete. This establishes TV reachability and Home Assistant availability on loopback. Physical IoT Home rendering and a real Beko cycle remain open.

## 2026-12-18 · Launch PC games from the TV (GS-0 to GS-3)

Source work only; see [ADR 0013](docs/adr/0013-pc-game-launch.md) for the source findings, contract and security model. New gateway routes `GET /api/v1/gaming/catalog`, `GET /api/v1/gaming/art/<id>` and `POST /api/v1/gaming/launch`; Gaming screen game grid with launch, wake, busy/resume and offline states.

Verified: 22 gateway and 9 dashboard tests for the feature (gateway 209 pass + 4 existing TODOs, dashboard 80/80), typecheck and build. Independent review: PASS-WITH-NOTES; all findings fixed except the shared contract-register question. Desktop Chromium at 1920×1080 against the gateway and a loopback stand-in for Sunshine `serverinfo`: art and placeholders, launch reaching the webOS call (browser preview), busy with "Resume", offline, periodic status refresh and remote Down from a tile reaching the launch actions.

GS-4 runbook added at [docs/gaming-setup.md](docs/gaming-setup.md), with `scripts/gaming-catalog-from-sunshine.mjs` (9 tests; independent Haiku review, two findings fixed, two rejected against Sunshine source) to build the catalogue from Sunshine's app list. Sunshine packaging source shows its Windows firewall rules apply to all network profiles; the runbook restricts them to Private with approval.

Not verified: Sunshine on the PC, Moonlight TV on this TV, the luna launch with parameters, controller input, Wake-on-LAN, latency and audio sync. The PC is on Wi-Fi only.

## 2026-12-17 · Five companion scenes

Added shuttle traffic, a ferry and wake, migrating birds and ice, a perspective-projected satellite, and a coupe with grid-synchronised lighting. Four lake surfaces now refract the underlying art. The miniature Studio preview follows the Home crop. See [ADR 0012](docs/adr/0012-layered-ambience.md).

Isolated Chrome 158 at 1920×1080, local Vite build, API requests blocked. Measured synchronous render time in ms using performance.now() around the draw in 3.5 s idle samples at 960×540, before and after. Solar Flare served as an unchanged control. These measurements exclude deferred painting and GPU compositing.

| Scene | Before | After | After p95 |
| --- | ---: | ---: | ---: |
| Neon Horizon | 0.448 | 0.577 | 0.8 |
| Tokyo Midnight | 0.263 | 0.397 | 0.6 |
| Arctic Pulse | 0.402 | 0.637 | 0.9 |
| Solar Flare | 0.350 | 0.331 | 0.6 |
| Synthwave | 0.132 | 0.205 | 0.3 |
| Obsidian | 0.353 | 0.994 | 1.4 |

After the change each idle, Home and Studio canvas averaged 30 draws/s with a 33 ms p95 draw interval and no observed gaps over 50 ms. Studio and Home samples lasted 1.1 s each. Both animation switches stopped repeated draws in Studio and idle for every scene. Reduced motion stopped repeated Studio draws. Inspected crops and verified the 66 dashboard tests, vue-tsc, diff check and production build. Existing HLS chunk size warning remains. No physical-device or long-duration measurements.

## 2026-12-17 · Solar Flare drive and camera travel

The rover now has independently suspended bodywork, rolling tyres, dust and five speeds of passing terrain. All six themes have bounded camera travel. See [ADR 0012](docs/adr/0012-layered-ambience.md).

Isolated desktop Chrome 158 at 1920×1080 averaged 30 draws/s in all 18 scene and view combinations. The 95th percentile draw interval was 33–34 ms. No sampled interval exceeded 50 ms. Home and Studio samples lasted 1.1 s each. Idle samples lasted 10 s for Solar Flare and 1.5 s for each other theme. Both animation switches and reduced motion stopped repeated Solar Flare draws. Checked the terrain at six points through 267 s.

Mean synchronous render time in ms for the 960×540 idle canvas. The prior column uses the previous pass's 300-frame benchmark below. Live sampling differs, so the differences cannot be attributed solely to the artwork. GPU compositing and display presentation are outside these measurements.

| Scene | Prior | Live | Live p95 |
| --- | ---: | ---: | ---: |
| Neon Horizon | 0.320 | 0.513 | 0.7 |
| Tokyo Midnight | 0.177 | 0.271 | 0.5 |
| Arctic Pulse | 0.265 | 0.478 | 0.7 |
| Solar Flare | 0.101 | 0.248 | 0.4 |
| Synthwave | 0.058 | 0.149 | 0.2 |
| Obsidian | 0.244 | 0.462 | 0.7 |

All 64 dashboard tests, vue-tsc and production build passed. Vite flagged the existing HLS chunk size. Physical TV performance remains unverified.

## 2026-12-16 · Ambient backgrounds

### Layered artwork and moving Synthwave grid

All six scenes now composite native-resolution artwork cutouts with canvas effects. The sun and road in Synthwave are procedural. See [ADR 0012](docs/adr/0012-layered-ambience.md). Dashboard tests passed (60), as did vue-tsc and the production build. Desktop Chrome 158 at 1920×1080 averaged 30 draws/s in each of the 18 combinations of wallpaper and view. The 95th percentile interval was 33–34 ms with no sampled gaps over 50 ms. Samples ran for 3 seconds on idle and 1.1 seconds each on Home and Studio. Both animation switches and reduced motion stopped repeated Synthwave draws.

Synchronous render cost in ms at 960×540, measured with performance.now() over 300 frames per scene after 30 warm-up frames. Includes transform updates, excludes deferred painting and GPU compositing. Small differences are within timing variability. Physical TV and long-run performance remain unverified.

| Scene | Before | After | After p95 |
| --- | ---: | ---: | ---: |
| Neon Horizon | 0.283 | 0.320 | 0.5 |
| Tokyo Midnight | 0.144 | 0.177 | 0.3 |
| Arctic Pulse | 0.265 | 0.265 | 0.4 |
| Solar Flare | 0.126 | 0.101 | 0.2 |
| Synthwave | 0.087 | 0.058 | 0.1 |
| Obsidian | 0.258 | 0.244 | 0.4 |

### Previous passes

Neon orbit and scene polish follow-up. The ringed city now uses the same renderer on Home, Studio and idle, including 81- and 102-second orbital tracks. The separate aurora remains in Music. Chrome 158 at 1920×1080 measured 30 draws/s on each view, with 33–34 ms p95 intervals and no gaps over 50 ms during the samples (3 seconds idle, 1.2 seconds each on Home and Studio per theme). Both animation switches and reduced motion stopped repeated Neon draws. All 58 dashboard tests, type checking, production build and ecosystem check passed.

Mean synchronous render cost in ms at 960×540, with 30 warm-up and 300 timed frames per scene. Neon compares the scene renderer across both passes. The previous idle-only mountain aurora used a different canvas.

| Scene | Before | After | After p95 |
| --- | ---: | ---: | ---: |
| Neon Horizon | 0.100 | 0.279 | 0.4 |
| Tokyo Midnight | 0.134 | 0.145 | 0.2 |
| Arctic Pulse | 0.257 | 0.262 | 0.4 |
| Solar Flare | 0.095 | 0.103 | 0.2 |
| Synthwave | 0.064 | 0.079 | 0.2 |
| Obsidian | 0.239 | 0.231 | 0.3 |

Obsidian follow-up in desktop Chrome 158 added 78-second and 115-second orbital lanes. At 960×540 the mean rose from 0.110 to 0.241 ms over 600 timed calls after 30 warm-up frames. The idle preview drew 120 frames in four seconds. All 57 dashboard tests passed, including the orbit and occlusion check. Type checking and build passed. The original six-scene comparison follows.

NEX-004 desktop review covered all six wallpapers on Home, Studio and idle. Frame scheduling carries fractional refresh intervals forward and pauses covered routes. Both animation switches, reduced motion and simulated document hiding stopped repeated canvas draws. Dashboard tests passed (56), as did vue-tsc, the production build and the companion ecosystem check.

Headless Chromium 148 on Windows, 30 warm-up frames then 300 timed calls per renderer with performance.now(). Values measure synchronous canvas work in milliseconds, excluding deferred compositing. Idle cadence sampled separately for 2.1 seconds per wallpaper at 1920×1080 was about 30 fps. No TV or simulator results.

| Renderer | Mean before | Mean after | After p95 |
| --- | ---: | ---: | ---: |
| Neon Horizon, 960×540 | 0.089 | 0.101 | 0.2 |
| Tokyo Midnight, 960×540 | 0.109 | 0.129 | 0.2 |
| Arctic Pulse, 960×540 | 0.213 | 0.261 | 0.4 |
| Solar Flare, 960×540 | 0.072 | 0.091 | 0.2 |
| Synthwave, 960×540 | 0.058 | 0.067 | 0.1 |
| Obsidian, 960×540 | 0.132 | 0.101 | 0.2 |
| Neon idle aurora, 1000×560 | 7.768 | 2.684 | 2.9 |

## 2026-12-15 · Doorbell: live audio

The doorbell player now plays the C31's audio. The DevSwarm C31 bridge muxes the camera's Opus audio as AAC-LC into the fragmented MP4 that the gateway already proxies; the gateway is unchanged.

- **MSE type.** `fmp4-mse.ts` builds the SourceBuffer type from every track in the init segment (`avc1…, mp4a.40.N`, or `opus`). A video-only type makes Chromium reject an init segment that carries audio, so this change is required before any audio reaches the feed. Video-only feeds get the same type as before.
- **Sound.** The doorbell `<video>` no longer starts muted. Playback starts with sound and falls back to muted only when the browser refuses audible autoplay; the controls can unmute.
- **Tests.** `test/fmp4-mse.test.ts` adds an audio-and-video init segment from the bridge's muxer, esds parsing, a cut-short esds, Opus, and the sound fallback; dashboard 47/47, `vue-tsc` and `vite build` clean. In Chromium MSE the new type plays the bridge's output with audio, and the old type fails to append it.

Not yet verified: the full camera → bridge → gateway → dashboard path, and webOS (AAC-LC in the TV's MSE, autoplay with sound in the packaged app).


## 2026-12-15 · IPTV guide matching and programme details

Implemented in the gateway, importer and dashboard; uncommitted on `feat/iptv-guide-enrichment`. Design: [ADR 0010](docs/adr/0010-iptv-guide-matching-and-details.md). Next step, proposed only: [ADR 0011](docs/adr/0011-iptv-custom-guide.md) custom guide for iptv-org IDs.

- **Matching.** Exact, case-insensitive, feed-suffix and display-name fallbacks, unambiguous only, never across countries. Feed and name matches are labelled approximate in the guide. On the operator's files, channels with listings went from 410 to 664 of 2,935.
- **Details.** Sub-title and episode in the guide rows; the Now cell opens a 24-hour schedule with descriptions and categories from `GET /api/v1/iptv/schedule/{id}`.
- **Limits.** The programme limit counts only kept programmes. Descriptions are dropped before a snapshot is refused for size.
- **Parity.** The PowerShell importer applies the same rules; a test and a run on the real files give identical output.
- **Evidence.** Gateway 138/138, dashboard 51/51, typecheck and build clean, eleven mutation checks caught, desktop Chromium check. Not verified on webOS. Independent review: rejected, fixed, then accepted with nits; the nits (two quadratic scans) are fixed and tested, but that last fix was not re-reviewed.
## 2026-12-14 · Doorbell: live start fails closed

The gateway now waits for the bridge to confirm `device.start_livestream` before reporting LIVE. A refused or unanswered start returns `502 eufy_livestream_failed` and leaves the state asleep. Previously the gateway reported LIVE with no video. Tests: `test/doorbell-eufy-start.test.mjs` (3), and the existing Eufy suites were updated to acknowledge the start; gateway 119/119. A mutation that removes the success check fails two tests.

Open on the live bridge: the Eufy login or station connection (push-token and station timeouts in the bridge log), and go2rtc's producer URL, which points at the Docker host `eufy-security-ws`.

## 2026-12-14 · Phase 3 · IPTV providers, refresh and logos

Implemented in the gateway and dashboard. Not verified on the packaged TV app, and not yet independently reviewed. Design: [ADR 0009](docs/adr/0009-iptv-providers-refresh-logos.md). Operator guide: [IPTV](docs/iptv.md).

- **Store.** Private provider folder (`NEXUS_IPTV_DIR`) with an index, a snapshot and a source file per provider. No read endpoint returns a source address. The legacy single file still loads, and its channel IDs are unchanged.
- **Refresh.** M3U and XMLTV are fetched under the relay's public-address, port and redirect rules, with size limits and atomic replacement. A failed refresh keeps the previous listings and stores only an error code. The scheduler runs every 10 minutes and can be turned off with `NEXUS_IPTV_REFRESH=off`.
- **Playback switch.** Turning playback off removes HLS links at read time, so it takes effect before the next refresh.
- **Logos.** `/api/v1/iptv/logo/<channelId>` checks the image signature, caps size at 512 KiB, and caches for six hours. The dashboard loads logos with its auth headers, so no token appears in an image URL. This replaces the query-token design in ADR 0009.
- **Routes.** Provider list, create, update, delete and refresh under `/api/v1/iptv/providers`. Access uses the paired token with LAN auth on, or loopback plus `X-Nexus-Playback: 1` otherwise.
- **Dashboard.** Settings → IPTV providers has add, refresh, enable, playback and two-step delete. The guide shows logos.

Checks, run on 2026-12-14 against the working tree (not committed):

- Gateway `node --test test/*.test.mjs`: 116/116 pass. New suites cover the provider store and merged guide, refresh and parser, and provider and logo routes.
- Mutation checks, each restored afterwards: logo sniffing removed (1 failure), local UI gate bypassed (2 failures), playback eligibility widened (1 failure), playback-off read-time filter removed (1 failure).
- Dashboard `npm test`: 39/39 pass. `vue-tsc --noEmit` is clean. `vite build` succeeds.

Bugs the tests found and that were fixed: the source file was written before its folder existed; HLS-only playlists were reported with the wrong code; a provider without a source reported a fetch failure instead of no source; and turning playback off did not stop HLS links until the next refresh.

Not yet done: physical webOS playback of provider channels, the device check for logo images, and independent review of ADR 0009. Commit and push await approval.

## 2026-12-14 · IPTV phase 2 playback

Read [ADR 0008](docs/adr/0008-iptv-playback.md) and [IPTV setup](docs/iptv.md) before changing the importer or relay. The current private v2 import exposes 2,537 HLS candidates among 2,935 channels. At import, 367 also had guide listings. Counts describe metadata only.

Desktop Chromium decoded video from 24 Hour Free Movies, 50 Cent Action and 70s Cinema. Verified channel switching, decoded audio bytes and mute state, fullscreen at 1280×720 and 1920×1080, Back and focus return, automatic overlay hiding and Retry after an intercepted 404. The 30 category choices fit at 720p with and without preview. Closed playback after checks.

Typecheck, build, 66 gateway tests, 36 dashboard tests and ecosystem checks passed. Vite flagged the on-demand hls.js chunk at 600 kB (187 kB gzip). No simulator or physical TV playback evidence. Check packaged playback, sound and remote controls next. Provider management and automatic refresh remain separate work.

## 2026-12-14 · Local IPTV channel guide

Start with the [operator guide](docs/iptv.md) and [ADR 0007](docs/adr/0007-iptv-guide.md). One local playlist and its optional XMLTV snapshot feed Live TV → Channel guide. Settings → IPTV providers shows coverage and reloads gateway metadata. No stream or logo requests are made.

The Windows import accepted 2,935 HTTP(S) entries and skipped one SRT entry. The 113 raw group labels resolve to 29 individual categories. XMLTV matched 22,283 programmes across 410 channels. The last listing ended in the imported schedule at 23:30 UK time on 19 December 2026. Reimport an updated guide for later dates. A guide match says nothing about playback availability.

Desktop browser evidence includes 1280×720 and 1920×1080 layouts, BBC One search, keyboard favourite and reload, Movies filtering, With guide, pagination, a simulated 503 and recovery after reload. Typecheck, build, 57 gateway tests including a PowerShell import and 36 dashboard tests passed. No simulator, physical TV or playback tests. Next investigate safe authorised playback and provider administration independently.

## 2026-12-14 · Gaming and PC Desktop preferences

Phase 1 is implemented. See the [agent handover and next steps](docs/research/game-streaming-and-emulation.md) and [ADR 0006](docs/adr/0006-pc-preferences.md). The next phase is read-only capability diagnostics. Embedded playback, host selection and session management remain open.

Desktop browser replay at 1280×720: choose HDMI 1 for Gaming, hide its guide and reload. Gaming showed HDMI 1 first without steps. Desktop retained Moonlight and its guide. Select HDMI 2 for Desktop, reset Gaming and verify Desktop keeps HDMI 2. Both modes were reset after the check. Arrow keys and Enter reached Gaming settings and Escape focused the Settings rail. At 1920×1080 Desktop settings fit the viewport and reduced motion stopped the rain animation.

Typecheck, production build, 52 gateway tests, 36 dashboard tests and ecosystem checks passed. Independent source review found no blocker. No simulator or physical TV run, app launch, input switching or streaming test for this phase.

## 2026-12-14 · Mission Control

Desktop browser checks at 1280×720 and 1920×1080 covered the Windows gateway, blocked metrics request, automatic stale recovery, reduced motion and Escape to Home. The gateway and dashboard suites passed 52 and 33 tests respectively. DevSwarm was unconfigured. Backup, physical topology and TV performance remain unverified.

## 2026-12-14 · Weather Centre and Studio

Desktop preview verified a live seven-day response with 168 hourly values, day selection, hourly paging, failure messaging with a blocked request, and recovery after reload. Studio changed Home to Tokyo Midnight and restored Neon Horizon. A one-minute idle test and manual preview both woke on Enter with focus restored. The preview was returned to five minutes. Home had no active animations under emulated reduced motion. Physical TV rendering, wake behaviour, frame timing and package size acceptance remain open.

## Home V2 styling across screens

Library, Live TV, Gaming, Desktop, Front Door, Settings, and Pair TV now use the shared skyline header and Home V2 styling. All seven rendered in the desktop browser at 1280×720. At 1920×1080 with reduced motion enabled, no active animation was observed. Arrow keys changed the Library selection, Enter opened details, and arrow focus worked on Live TV. Physical TV behavior, native app and input actions, and live playback remain unverified in this pass.

## Home, weather and Music V1

Home and Music share a local clock and gateway weather display. Settings validates and saves an optional UK town on the device. The Music visualiser responds to a selected local audio file. Spotify uses a separate native app handoff. See [ADR 0004](docs/adr/0004-home-weather-music.md).

Desktop browser checks covered Home at 1280×720, rendering the Music aurora, and returning Home with Back. Settings saved a UK town and live weather appeared on Home and Music through the loopback gateway. This slice has no simulator or physical TV evidence. Native Spotify launch, local file selection and playback on webOS, and live weather through the deployed gateway are open checks.

## Current source and target — 2026-12-13

Source defaults the gateway to loopback, supports a configured host and forces paired-token authentication on non-loopback binds. Pairing and revocation, library range streams, doorbell controls and a read-only DevSwarm summary adapter exist in source. They do not prove secure LAN operation, live integration, TV compatibility or deployment. The session exposes a direct bridge URL and cold-start ring behavior needs proof. See the shared [ecosystem plan](../dev-swarm-os/docs/ecosystem/README.md).

The planned wired loft switch connects an independent always-on server and both PCs; the TV uses Wi-Fi and the legacy NAS stays on a private isolated path. A Q558 is a candidate only. Windows is staging; household services should work with the main PC asleep. The target and live routes remain unverified.


Historical log through 2026-12-06; source review note added 2026-12-13.

## Overall status

**Phase 1 — dashboard shell built, packaged, and opened in the webOS TV 22 simulator.** Typecheck, production build, desktop layout/input inspection, IPK packaging, simulator rendering, and simulated remote navigation pass. Physical TV and NAS validation remain incomplete.

**Phase 2 gateway first slice — implemented and locally checked.** An ephemeral loopback server returned 200 for both mock endpoints, 404 for an unknown route and 405 with `Allow: GET` for POST; invalid port handling and the loopback address were checked. Dashboard typecheck passed. LAN and device integration remain open.

## Workstreams

| Workstream | Status | Findings / blocker | Next action |
| --- | --- | --- | --- |
| Repository and workstation | Inspected | At initial inspection no Git repository was reported; current status confirms a Git worktree on master. Node v26.14.0/npm 11.21.3 present. WSL reports `Wsl/E_ACCESSDENIED`; webOS CLI 3.2.6 is installed locally in the repo. The simulator runtime is copied under the ignored workspace tools directory for repeatable CLI launches. `package-lock.json` records resolved dependencies. | Use the existing Git worktree and documented local simulator path. |
| Dashboard shell | Implemented; typechecked, built, inspected | Vue 3, TypeScript, Vite, Pinia, Vue Router, Tailwind 3.4; mock-only dashboard with sample label, hash routes, keyboard spatial focus. Typecheck/build and 1920×1080 desktop inspection pass. | Continue simulator checks; then obtain firmware confirmation before physical deployment. |
| Dependency advisories | Reviewed | `npm audit` reports 19 findings (2 critical, 5 high, 12 moderate), including `cross-spawn` and `proxy-addr` in the CLI tree and `minimatch` in `vue-tsc`. No auto-fix applied. CLI is dev-only and not in the TV IPK. | Review/update tool dependencies before production; avoid exposing the CLI's local server to untrusted networks. |
| webOS 22 app path | IPK packaged; simulator smoke check passed | Chromium 87; CLI is unified `@webos-tools/cli` 3.2.6. TV 22 Windows simulator 1.4.1 runtime is staged under the ignored workspace tools directory. `ares-launch` now returns success; the dashboard renders and simulated remote navigation opens Services. App ID `org.nexustv.dashboard` is provisional. | Continue simulator checks; confirm TV software before any device deployment. |
| Rooting and privileged features | Researched | RootMyTV does not support launch webOS 22/23 sets; newer community research exists but exact firmware applicability is unknown. | Keep root out of baseline; only reconsider after exact version, source review, recovery analysis, and explicit approval. |
| DNS-320L / Alt-F | Direct link reachable; read-only status inspected | User configured new PC Ethernet `192.168.99.2/24` in ActiveStore; NAS status at `192.168.99.1` identifies Alt-F 1.0 and DNS-320L-Ax, with 256 MB memory. The page reports a 320.1 GB disk, ext4 filesystem 292.8 GB with 281.5 GB available, and disk health passed. After the user corrected the clock, the status page showed the current date; the earlier unsaved-settings warning was absent on recheck. HTTP and SMB ports reachable; unauthenticated share listing returned access denied. | Establish authorized share access without transmitting credentials in chat. Do not format or initialize disk. |
| IPTV / playback | Desktop playback verified | One optional private v2 import, XMLTV matching, device-local favourites, HLS preview and fullscreen. | Verify C2 playback and remote controls. Keep multiple providers separately scoped. |
| Recording / tuner | Researched | TVHeadend supports external DVB/IP sources and multi-host topology; native LG tuner extraction is unverified. | Prefer external tuner on capable Linux host; confirm tuner, mux concurrency, EPG and storage behavior. |
| Privacy / picture processing | Researched | Network filtering is a safer first route; α9 internals and proprietary controls are undocumented; RTX VSR is plausible on workstation. | Start with passive network baseline; no service changes or enhancement claims until measured. |
| Open-source project/license review | Initial inventory | LG SDK, Alt-F, TVHeadend, Transmission, RootMyTV, Homebrew Channel reviewed at project level; HBC is MIT. | Review licenses/maintenance for any specifically selected code/dependency before reuse or distribution. |
| PC game streaming and emulators | Plan added | Moonlight TV community native client exists; browser-only implementation is not feasible for GameStream transport. PCSX2 recommends local SATA/M.2 game images due read latency. | Review exact Moonlight release, then test target TV/client/controls only with approval; keep the PC as execution host and NAS as archive. |
| PC remote desktop and input | Plan added | Sunshine/Moonlight can provide a desktop session. LG Bluetooth input exists on supported models, but Moonlight TV/webOS has keyboard and pointer limitations reported by the community. | Test C2 paired combo; retain direct-to-PC or HDMI Moonlight client pairing for reliable mouse/keyboard work. |
| Sample library slice | Built; simulator smoke check passed | Persistent navigation rail, `/library` hash route, fictional five-item catalogue and details view. Typecheck and production build passed. In TV 22 simulator the Library route opened, directional focus changed the selected title and Select revealed details. A native light button background was corrected after inspection. | Check smaller viewports and physical TV input before claiming broader compatibility; real media and playback remain future work. |
| Expansion UI batch | Built and smoke-checked | Dashboard sample status areas; fictional `/tv` guide; disconnected `/gaming` and `/desktop` screens. Typecheck, production build and IPK packaging passed. Desktop browser opened five routes at 1920×1080 and 390×844 without horizontal overflow. TV 22 simulator displayed the guide and simulated remote Down/Select changed channel. | Extend physical-device and accessibility checks; real integrations, playback, streaming and pairing remain unimplemented. |
| Phase 2 gateway first slice | Implemented; local smoke check passed | `apps/gateway` uses Node built-ins and serves mock routes on `127.0.0.1`, with port validation and JSON errors. Both success routes, 404, 405, loopback address, invalid port and EADDRINUSE rejection were checked; dashboard typecheck passed. `npm install --package-lock-only --offline --ignore-scripts` succeeded. | Investigate TV origin, TLS trust and pairing against the [LAN design](docs/security/phase-2-lan-design.md) before enabling access. |

## Environment observations

- Workspace: `C:\wamp-server\www\lg-tv-nexus-dashboard`; initial inspection recorded no `.git` directory or existing project files; current Git status confirms a worktree on master.
- `node --version`: `v26.14.0`; `npm --version`: `11.21.3`.
- `wsl --status`: denied with `Wsl/E_ACCESSDENIED` (no distro/environment details obtained).
- `node`, `npm`, `pnpm`, and `git` commands are available. `webos`, `ares-package`, and `ares-install` were not found in PATH.
- `npm install` succeeded after network access was allowed; it created `package-lock.json`. Adding the local webOS CLI increased the installed tree to 550 audited packages and revealed 19 advisories; no automatic fix was applied.
- `npm run typecheck` passed. `npm run build` passed when run outside the restricted filesystem sandbox; the sandboxed build hit a Vite `realpath` EPERM for a workspace file.
- Production bundle was served locally and inspected at a 1920×1080 browser viewport. Document dimensions matched the viewport, there were no console errors after adding an empty data favicon, and keyboard focus/Enter interactions behaved as intended.
- LG's current unified CLI and webOS TV 22 simulator were researched. The CLI is installed repository-locally; `npm exec -- ares -V` reports 3.2.6 with APPDATA redirected to ignored workspace data. `ares-package` produced `org.nexustv.dashboard_0.1.0_all.ipk`. The simulator bootstrapper unpacks the Electron runtime to a temporary folder; staging that runtime under the ignored workspace tools directory with the versioned executable name expected by ares fixed CLI launching. The dashboard renders and simulated directional focus/Services navigation works. See [webOS toolchain research](docs/research/webos-toolchain.md).
- The CLI dependency tree now has 19 audit findings (2 critical, 5 high, 12 moderate). No remediation was applied; see [webOS toolchain research](docs/research/webos-toolchain.md).
- The documented `npm run gateway:start` command started the mock gateway on a chosen loopback port; it was stopped after inspection. In TV 22 Simulator 1.4.1, the dashboard's `location.origin` was `file://`; a disposable HTTP probe with a custom header received a GET without an Origin header or observed OPTIONS preflight. This is simulator-specific and does not establish TV or TLS behavior. See [LAN design](docs/security/phase-2-lan-design.md).
- User reported TV Software Version `23.25.55` on 2026-12-06; it has not been independently checked and the separate webOS TV Version remains unconfirmed. No physical TV/NAS query was attempted; NAS firmware and capabilities remain unconfirmed.
- On 2026-12-06 the user reported the NAS was connected by LAN to the PC. Read-only workstation inspection showed Ethernet 3 up at 1 Gbps with self-assigned IPv4 `169.254.x.x/16` and no gateway; Wi-Fi has a separate 192.168.99.x connection. No NAS address or identity was confirmed and no NAS login, configuration or storage operation was attempted. The physical cabling and NAS network settings need confirmation.
- The separate DevSwarm [project plan](../dev-swarm-os/SWARM.md) records a prior direct management link on `192.168.99.0/24` (NAS `.1`, Windows `.2`) with Wi-Fi as the default route. Its [feasibility report](../dev-swarm-os/docs/phase-0/p0-01-gateway-wake-feasibility.md) records a previous Alt-F 1.0 status response at `.1`, and proposes an isolated routed/VLAN path for independent network access. The record predates the new PC; the present Ethernet interface has a different address, and bridge capabilities, routing, isolation and NAS reachability are not yet verified. The user intends to use a Wi-Fi Ethernet bridge; do not treat it as proven isolation or change the established plan without checking actual hardware and topology.
- Current route inspection found Wi-Fi is the IPv4 default route and no `192.168.99.0/24` route is configured. No NAS access was attempted through the unrelated Wi-Fi default route. The [NAS integration plan](docs/architecture/nas-integration-plan.md) records shared topology, storage boundaries and remaining verification gates.
- User confirmed that the NAS is currently connected directly to the PC. Ethernet 3 is connected with DHCP enabled and a self-assigned address. An attempt to apply the previously planned temporary `192.168.99.2/24` address was rejected by Windows with `Access is denied`; reinspection confirmed DHCP remains enabled and the interface connected. Administrator rights are needed before the old NAS address can be checked over the intended direct link.
- Subsequently, the user applied `192.168.99.2/24` to Ethernet 3 in ActiveStore. Address became Preferred, DHCP on that interface is disabled, and Wi-Fi remains the IPv4 default route. On 2026-12-06 the public status page at `192.168.99.1` returned Alt-F 1.0, model DNS-320L-Ax, 256 MB memory, one 320.1 GB WDC disk and a mounted read-write ext4 filesystem of 292.8 GB with 281.5 GB available. Its clock reported 2000-01-01 and the page warned that settings had changed since last save; no fixes or writes were attempted. TCP 80 and 445 were reachable over Ethernet 3; `net view` share enumeration returned access denied. Hardware revision, kernel and package versions remain unverified.
- Later on 2026-12-06 the user reported correcting NAS time. A fresh status request showed 2026-12-06 21:55:50 GMT; the workstation showed 21:56:40 UTC roughly 50 seconds later. The earlier changed-settings warning was not present in that response. Clock persistence across reboot and time synchronization remain unverified.

## Decisions

- Proposed hardware change (2026-12-06): the user is considering an i3-8100/H310M S2H system with 8 GB DDR4 to replace the DNS-320L in the NAS, media-server and DevSwarm roles. Hardware has not been purchased or configured; storage migration, backup, network isolation and OS selection remain open. Keep existing NAS contents intact until a reviewed migration.
- Phase 0 deliverable is documentation and feasibility evidence only.
- Proposed topology is client app on TV + local gateway on a separately verified host + NAS as storage. No heavyweight service is assigned to the DNS-320L yet.
- Target app build baseline is webOS TV 22 / Chromium 87 until the exact installed platform is confirmed.
- Developer Mode is for development; long-term stock deployment requires an approved LG store path or another lawful, technically verified mechanism.
- Proposed Gaming module keeps Sunshine and all games/emulators on the PC; the TV is a Moonlight client and the NAS stores archive/backup copies. Switch emulation remains experimental and no emulator is selected.
- Proposed PC Desktop mode is a fixed Sunshine/Moonlight desktop handoff. Input may pair to the C2, PC, or HDMI client; no generic remote-shell endpoint is planned.
- Native tuner/root operations are optional experiments and cannot block the stock app.
- Phase 2 gateway first slice bound to `127.0.0.1` only, served mock status only, and sent no CORS headers. [ADR 0003](docs/adr/0003-authenticated-doorbell-media-proxy.md) (2026-12-13) supersedes the [loopback first-slice ADR](docs/adr/gateway-loopback-first-slice.md) for LAN access: fail-closed paired-token auth on non-loopback binds, a short-lived authenticated doorbell media proxy, and persistent one-time TV pairing with no PIN per stream. LAN exposure still requires ECO-20 boundary, TLS/trust and origin evidence; physical TV reachability and webOS decoding remain unverified.

## Phase 0 review gate

The initial report, feature feasibility classes, architecture proposal, risk register, and roadmap were reviewed. Phase 1 has a simulator-first shell; typecheck/build/browser checks pass, and the app has passed a basic TV 22 simulator rendering/navigation smoke check. Broader simulator coverage and physical-device validation remain open.

