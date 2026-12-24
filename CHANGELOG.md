# Changelog

## Unreleased – December audit fixes

**Settings to check when upgrading**

- `NEXUS_DOORBELL_MODE` no longer defaults to the mock doorbell. Set `mock` to keep the demo.
- If the TV reaches the gateway by a public-style host name, add it to `NEXUS_ALLOWED_HOSTS`. IP addresses, single-word names and `.local`, `.lan`, `.home`, `.internal` and `.home.arpa` names work without it.

**On the TV**

- Front Door shows LIVE only while the picture moves. When live view fails it says why and offers **Try again**.
- One screen that cannot show the camera no longer stops the view on another screen.
- Home and Front Door say so when doorbell rings stop reaching Nexus for more than 30 seconds (`eufy` mode).
- "Ringing" clears when the ring banner goes away.
- Holding OK no longer presses the next button by accident. On Front Door and the ring banner, a quick second press doesn't either. Before this, a second press on Stop or Dismiss could start the camera.
- In `eufy` mode Front Door says it has ring alerts only, Start Live View is off, and Home offers Open Front Door instead of View Live. Home no longer offers a live view when no doorbell is set up.
- A doorbell that is not set up says so. The demo doorbell is labelled Demo everywhere on Home and Front Door.
- A doorbell ring appears above fullscreen channels and films. It never takes the remote's focus: press Up, then OK. In `eufy` mode it offers only Dismiss, because live video cannot start there yet. Rings show only while Nexus is open on the TV, and make no sound.
- Back closes the open player or list before it leaves the screen. Not yet checked on a TV.
- A failed guide refresh keeps the guide and the channel you are watching.
- A paired TV no longer shows sample films or services when the gateway is down or its library is empty. In an outage it shows the last real data with its time.
- Turning animations off no longer blanks the app after a visit to Mission Control.
- Mission Control says when the doorbell is not set up or is the demo, and stops showing Ringing once the ring is over. It checks every 30 seconds, so it can miss a short ring; the ring banner does not.
- Doorbell video with keyframes 2 s or more apart plays without constant skipping.

**On the gateway**

- Revoking a device closes its open video and event streams, and reports an error if the change could not be saved.
- Web pages can no longer start pairing, list devices or revoke them.
- In `eufy` mode the gateway listens for rings while idle and reconnects by itself.
- The gateway exits if its port is taken, stops within about 5 seconds even if the Eufy service has frozen, and starts even if the saved doorbell history is locked.
- A device that stops answering part-way no longer holds up the status view.
- The native doorbell launcher keeps go2rtc on this PC only.

## Unreleased – Main Dev PC on the Mission map

- The Mission map shows a **Main Dev PC** node on the ecosystem bus as the host of the Nexus Gateway, Sunshine and DevSwarm, which now sit beneath it in a new "On Dev PC" tier. The PC shows as online whenever the gateway answers.
- The Sunshine status check now reads Sunshine's unauthenticated GameStream `serverinfo` endpoint when `NEXUS_SUNSHINE_URL` is plain HTTP (port 47989 if none is given). It reports "Online", or "Online · streaming" while a game runs, instead of treating the missing `/` page as offline. HTTPS addresses still check the admin page.

## Unreleased – Recent IPTV channels

- Home shows **Continue on IPTV** with up to four recently watched channels, and Recent activity lists the last three. Choosing one opens the TV Guide and starts that channel. Channels are remembered only after their video starts, and only on this TV. [IPTV guide](docs/iptv.md)
- Closing the TV Guide player now returns focus to the channel's row instead of losing it when the table re-fits.

## Unreleased – Dashboard navigation

- The dashboard sidebar uses smaller icons and labels with more compact spacing. On TV layouts, the Nexus mark sits above the wordmark.

## Unreleased – IoT Home

- Added IoT Home beside Front Door, with a read-only view for the Beko washer-dryer and support for more devices through gateway configuration. [Setup and architecture](docs/adr/0014-iot-home.md)

## Unreleased — Launch PC games from the TV

- The Gaming screen lists games from a gateway catalogue file, with box art. Choosing one checks the PC's Sunshine host, can wake the PC, and opens Moonlight TV straight into that game. If another game is running, Nexus offers to resume it. [ADR 0013](docs/adr/0013-pc-game-launch.md)

## Unreleased — Animated backgrounds

- Synthwave now runs as an exact 24-second seamless driving loop with a clean sky plate, animated striped sun, two independent parallax mountain ridges, four roadside palm variants with contact shadows and wet-road reflections, and a coupe with grid-synchronised lighting and periodic suspension.

- Neon Horizon gains passing shuttles, Tokyo Midnight a ferry with a broken reflection, Arctic Pulse a migrating flock and drifting ice, Obsidian a rotating satellite, and Synthwave a coupe lit by the moving grid. Four lakes now refract their painted reflections. Studio’s miniature Home preview animates with the selected background.

- Solar Flare’s rover now rolls over moving terrain with rotating tyres, suspension travel and trailing dust. All six wallpapers have extra room for subtle camera movement.

- The six wallpapers now have independently moving depth layers. Synthwave redraws the striped sun and road continuously. Neon Horizon and Obsidian gain slow comets that pass behind the skyline. [ADR 0012](docs/adr/0012-layered-ambience.md)

- Neon Horizon now uses its ringed city artwork across Home, Studio and idle. Cyan and pink highlights orbit on separate tracks. Music retains the mountain aurora.
- Tokyo adds moving bridge lights and blossom gusts. Arctic adds travelling rays and reflected pulses, Solar adds textured rover dust and headlight glints, and Synthwave adds light sweeps across the sun and grid.
- Obsidian now has two slowly orbiting silver lanes that disappear behind the planet and foreground peaks.
- All six wallpapers now have artwork-aligned effects. Idle mode pauses the covered canvases, and Studio shows still previews when animations are disabled.
- Music reuses cached aurora strands. Arctic Pulse and Solar Flare have stronger shading behind the clock and Home text.

## Unreleased — IPTV guide matching and programme details

- More channels get listings: guide channels are now also matched ignoring case, without the iptv-org feed suffix, and by display name. These fallbacks need a single, same-country match, and listings borrowed from another feed are marked "≈". [ADR 0010](docs/adr/0010-iptv-guide-matching-and-details.md)
- Guide rows show sub-titles and episode numbers. Select a channel's Now cell for the next 24 hours, with descriptions and categories.
- A large XMLTV file no longer fails the import when most of its programmes are for other channels.

## Unreleased — IPTV guide and manual preview

- Added a PowerShell import for one local M3U/M3U8 playlist and optional XMLTV; metadata-only v1 is the default, with private plaintext provider links in opt-in `-EnablePlayback` v2. [Operator guide](docs/iptv.md)
- Added in-guide playback, fullscreen, sound controls and retry. hls.js loads on demand. The searchable grid fits all 29 categories without paging. The gateway relays eligible HLS media including standard AES-128 identity streams.
- DRM, provider credential headers, automatic downloads, logos and multi-provider editing remain unsupported. Physical TV playback is unverified.

## 2026-12-14 · Gaming and PC Desktop preferences

- Choose the first launch button, toggle the setup guide and reset preferences separately for Gaming and PC Desktop. Launches still require a button press.
- Fixed rain and snow motion in shared headers when reduced motion is enabled.
- Added diagnostics, PC WebSocket bridge versus native-client feasibility, LG WebRTC partnership restriction, and session-confirmation gates to the research handoff.

## 2026-12-14 · Mission Control

- Open Mission Control from Home to see animated network links, gateway gauges and a rolling download graph. Readings refresh every five seconds and show the last sample time on disconnect.

## 2026-12-14 · Weather and appearance

- Select the header weather to browse seven days and move through hourly temperature and precipitation in six-hour groups.
- Settings now opens Customisation Studio for six themes, independent wallpapers, Quick Access ordering, motion and idle display preferences.
- Added weather and daypart effects, a full-screen ambient preview and wake input handling.

## Unreleased — Home V2 styling across screens

- Restyled Library, Live TV, Gaming, Desktop, Front Door, Settings, and Pair TV with a shared skyline header, weather and clock, and screen-specific panels and controls.
- Desktop browser checks covered all seven at 1280×720. No active animation was observed at 1920×1080 with reduced motion enabled. Library arrow selection and Enter for details passed, as did Live TV arrow focus.

## Unreleased — Home, weather and Music V1

- Redesigned Home with a local-time greeting, featured media, quick access, and a labelled sample viewing row. Live gateway services, activity, and doorbell controls remain available.
- Added local time and optional weather to Home and Music. Settings saves a gateway-validated UK town on the device and can reset to the gateway default.
- Added an aurora Music screen with a visualiser for locally selected audio and a separate Spotify app handoff on webOS.
- Desktop browser smoke check covered Home at 1280×720, the Music aurora, and Back navigation. Physical TV behavior and Spotify launch remain unverified.

## Documentation reconciliation — 2026-12-13

- Recorded current source observations, target topology and shared cross-project controller; no live verification or deployment is implied.
- Added [ADR 0003](docs/adr/0003-authenticated-doorbell-media-proxy.md): authenticated short-lived doorbell media proxy and persistent one-time TV pairing (no PIN per stream). It supersedes the loopback-only first-slice ADR for LAN access.
- Reconciled gateway README, progress decisions, LAN design status and the stale config comment with current source: configurable host with fail-closed paired-token auth, CORS, revocable token hashes, adapters, media library and doorbell controls.
- Documentation/source-only change; no LAN exposure, TLS, ECO-20 boundary review, physical TV reachability or webOS decoding is claimed.



## Unreleased — Expansion UI batch

- Typecheck, production build and IPK packaging passed. All five routes rendered in the desktop browser at 1920×1080 and 390×844 without horizontal overflow; TV 22 simulator remote selection updated the sample guide. No physical hardware validation is claimed.
- Dashboard: added a "Sample capabilities" section with static Live TV, Recordings, Downloads and Connected devices empty/unavailable states; the existing sample label, service status and activity sections are unchanged.
- Added the `/tv` Live TV screen with five fictional channels and a fictional sample programme guide. Enter or click selects a channel; the screen states that sample data and playback are unavailable. No provider, stream or network request is included.
- Added `/gaming` and `/desktop` screens (one shared handoff view, configured by route props). They show disconnected/unconfigured status, explain the PC host and client handoff in plain language, and have no connect, launch or session actions.
- Added labelled Live TV, Gaming and Desktop navigation entries; the rail uses a tighter layout at short heights and a four-column grid at narrow widths.
- Route views focus a sensible target on entry (the selected channel, or the screen heading); Esc or Left returns to the rail through the existing single app-wide spatial handler.
- Added reduced-motion-safe, explicit dark control styles for the new components; no external images or dependencies were added.
- Real provider, PC streaming, device and gateway integrations remain unimplemented. The simulator check does not prove physical TV behavior.

## Unreleased — Sample library slice

- Typecheck and production build passed. TV 22 simulator smoke check confirmed Library navigation, title preview and details with the simulated remote. Corrected the simulator's native light button background. Smaller viewports and physical devices remain unverified.
- Added `App.vue` as the persistent layout: the navigation rail and the single spatial-navigation keyboard handler now live there, and `DashboardView` no longer registers its own.
- Added the `/library` hash route and a Library navigation item; Dashboard section links remain on `/`.
- Added a typed, fictional five-item sample catalogue (`src/data/library.ts`) and a Pinia library store, with no external images or network requests.
- Added a Library view: arrow keys move focus and preview items, Enter or click opens extra details, and the view states that playback and connections are not available.
- Added reduced-motion-aware detail transitions and library layout styles.

## Unreleased — Phase 2 gateway first slice (2026-12-06)

- Added `apps/gateway`, a loopback-only (`127.0.0.1`) Node HTTP service with two exact read-only routes, `/health` and `/api/v1/status`, both returning labelled mock data.
- Added strict `NEXUS_GATEWAY_PORT` parsing (default 8787), JSON-only responses with `Cache-Control: no-store`, a consistent error envelope, `405` with `Allow: GET` for other methods, and a nonzero exit on startup or bind failure.
- Added the root workspace entry and `npm run gateway:start`. Lockfile workspace entries were added by hand; no dependencies were added.
- Added the gateway README (startup, API, limitations, and gates before LAN access) and the loopback-only first-slice ADR.
- Implementation only: the gateway has not been started, no HTTP request has been sent, and no tests have been run. No device or network contact occurred.

## Unreleased — Phase 1 dashboard shell (2026-12-05)

- Added a Vue 3/Vite/TypeScript dashboard workspace with Pinia and hash-based routing.
- Added a mock-only dashboard featuring media, service status, activity, visible sample labeling, and directional keyboard focus.
- Pinned the CSS and production JavaScript targets to the documented Chromium 87 baseline using Tailwind 3.4.
- Added the initial shell contract and Chromium/routing ADR.
- Added `package-lock.json`; dependencies installed after enabling registry access.
- Typecheck and production build pass. Desktop browser inspection at 1920×1080 confirmed viewport fit and directional/Enter behavior; no tests or webOS/device validation have been run.
- Added the exact project-local webOS CLI 3.2.6 dependency, TV app metadata, required PNG icons, and ignored paths for local CLI data and IPK output.
- `ares-package` produced `org.nexustv.dashboard_0.1.0_all.ipk`; app ID is provisional. The dashboard opened from the built `dist` directory in the TV 22 simulator; dashboard rendering and simulated remote focus/Services navigation were confirmed.
- Fixed repeatable `ares-launch` by staging the bootstrapper-generated Electron runtime under the ignored workspace simulator tools directory and naming its executable as expected by the CLI.
- Removed the default missing-favicon console request. npm audit reports 19 findings in the development-tool dependency trees (2 critical, 5 high, 12 moderate); no automatic upgrade was applied.

## Unreleased — Phase 0 baseline (2026-12-05)

- Added initial project guardrails, feasibility matrix, architecture proposal, roadmap, and risk register.
- Added a proposed PC game streaming and emulator-library module plan; execution remains on the PC, with Moonlight as a separate streaming client and the NAS as archive/backup.
- Added a PC Desktop mode plan with keyboard/mouse input routes and a TV-client fallback.
- Recorded workstation inspection: Node/npm present; WSL access denied; webOS CLI not found in PATH.
- No code implementation, package installation, tests, benchmarks, device operations, or network changes performed.

