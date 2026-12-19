# Roadmap

This roadmap is provisional. The shell and gateway have evolved beyond the original first slice; see [progress](PROGRESS.md) for current source observations and evidence. The shared [ecosystem roadmap](../dev-swarm-os/docs/ecosystem-roadmap.md) tracks cross-project milestones and the independent server target. Later phases retain their gates.

| Phase | Outcome | Gate |
| --- | --- | --- |
| 0. Feasibility | Evidence-backed platform, NAS, media, security, and distribution proposal | Consolidated report reviewed; firmware and NAS unknowns explicitly tracked |
| 1. Foundation | Monorepo, design system, webOS app shell, remote navigation, browser simulator, IPK packaging | Shell dependencies, typecheck, build, desktop browser checks, app metadata/icons, CLI setup, and IPK packaging are complete. Dashboard opened in the TV 22 simulator; sample dashboard render and simulated remote focus/Services route were verified. CLI launch works with the staged runtime path documented in toolchain research. No physical install without user approval |
| 2. Gateway | LAN-only authenticated API, mock adapters, NAS capability discovery | Threat model, auth, URL/path validation; NAS benchmark before any daemon deployment |
| 3. Media and IPTV | Legal provider SDK, channel browser, EPG, playback, media library | Actual C2 protocol/codec tests; provider authorization and DRM boundaries documented |
| 4. Downloads and PVR | Transmission adapter, authorized download management, IPTV recording, optional TVHeadend PVR | External-host suitability, storage quotas, concurrency, recovery and recording tests |
| 5. Diagnostics and privacy | Read-only diagnostics; measured network baseline; reversible privacy profiles | Baseline evidence and rollback review; no system file deletion |
| 6. Advanced homebrew | Firmware-specific privileged adapters if viable | Exact firmware, independent method review, recovery understanding, and explicit user approval |
| 7. Picture enhancement | Native control research and external GPU prototype | Repeatable quality/latency/power measurements; optional only |
| 8. Integrations | Home Assistant, WoL, optional DevSwarm | Least-privilege tokens; Nexus remains operational without DevSwarm |
| 9. Production | Security, accessibility, performance and compatibility evidence; releases/docs | Physical-device validation, legal review, license selected, recovery/update story |
| 3B. Gaming module (proposed) | PC-hosted game/emulator catalogue and separate confirmed gaming session | After Phase 1 controls, validate the selected transport, controller, decoder, latency, audio, rights and title support. No ROM distribution or TV/NAS-side emulation. |
| 3C. PC desktop mode (proposed) | Separate PC desktop session with keyboard/mouse input | After Phase 1 controls, assess bridge/native feasibility, input handling and session locking. Keep gaming and desktop separate and require confirmation before replacing an active session. |

## Phase 3 · Settings → IPTV Providers

- **Guide, preview and fullscreen implemented.** A private `-EnablePlayback` import enables manual HLS playback. Categories use a single searchable grid. See the [operator guide](docs/iptv.md).
- **Providers, scheduled refresh and logos implemented (gateway and dashboard, unreviewed).** Up to 32 providers, each with private playlist and guide addresses, a refresh interval and a playback switch. The gateway refreshes due providers every 10 minutes, keeps the previous listings when a refresh fails, and proxies channel logos with image-signature checks. See [ADR 0009](docs/adr/0009-iptv-providers-refresh-logos.md) and the [operator guide](docs/iptv.md).
- **Remaining work** includes physical TV playback on the packaged webOS app, the device check for logo images, and independent review of ADR 0009. DRM and provider-specific credential headers remain unsupported.

## Phases 3B and 3C · Gaming and PC Desktop

1. **Local controls · implemented.** `/settings/gaming` and `/settings/desktop` store the first launch button and guide visibility independently. Each has its own reset. Launches remain manual.

2. **Game launch · implemented in source (2026-12-18).** Gateway catalogue and Sunshine `serverinfo` check; the Gaming grid opens Moonlight TV into the chosen game. Device test pending. See [ADR 0013](docs/adr/0013-pc-game-launch.md).
3. **Diagnostics · next.** Check decoder, audio and input capabilities in the packaged app on the C2.
4. **Playback experiment.** Compare a LAN WebSocket bridge with native playback. Measure latency, dropped frames and audio sync before choosing a transport.
5. **Separate management.** Give each mode independent hosts and presets. Gaming owns game selection and controllers. PC Desktop owns keyboard, mouse and scaling. Confirm before replacing any active session.

See the [agent handover](docs/research/game-streaming-and-emulation.md) for source files and test gates.

## Retro-futurist dashboard releases

These proposed releases group design work across the phases above. Mockups illustrate sample states. Keep a visible sample label on simulated content and distinguish stale, offline and unknown data from live results.

### V1 · Home, weather and ambient mode

- [Home](docs/mockups/home-v2.png) pairs a dark panoramic background with white typography, teal focus, blue depth and selective magenta accents. Use custom SVG icons with text labels and a local fallback when artwork is unavailable.
- Verify spatial focus, Enter and Back, focus restoration, couch-distance readability and reduced motion. Test the packaged Chromium 87 build separately from the desktop preview and record physical TV evidence separately. Preserve stock OLED protections.

- Match the greeting, date, clock and wallpaper to time of day and weather. Animate planetary rings, stars, passing aircraft and reflections with subtle optional parallax.
- Add Continue Watching with progress, resume and next episode, plus Recently Added. Gate real playback and history on authorized media sources and phase 3 tests.
- Add notification history, priority levels and Do Not Disturb for doorbell, media, weather, server, DevSwarm, gaming and calendar events.
- [Ambient](docs/mockups/ambient.png) starts after inactivity. Shift artwork, opt-in photos, clock, weather, music and events periodically. Hide private details by default and restore prior focus on remote input.
- [Weather](docs/mockups/weather.png) starts with fixtures. For live Open-Meteo forecasts use an opt-in configurable coarse location, a 15-minute gateway cache, validated responses, timestamps and stale/offline fallback. Keep provider keys on the gateway and review LAN access under ECO-20.

### V1.1 · Connected views and personalization

- Expand weather to hourly and weekly forecasts, rain, alerts, wind, UV, air quality, moon phase, sunrise and sunset. Verify source coverage and show unavailable fields honestly.
- [Front Door](docs/mockups/front-door.png) adds an in-app picture-in-picture preview, expand, dismiss, timeout and battery status when available. Require ECO-05 fixtures, ECO-20 boundaries and ECO-30 authorization and stream tests. Limit alerts to the active app and keep private imagery out of Ambient.
- [Mission Control](docs/mockups/mission.png) desktop preview includes animated links and live gateway metrics. Verify optional read-only summaries under ECO-05, ECO-20 and ECO-40, backup status and TV rendering next. Exclude client content, credentials and camera data. Home must work independently.
- Show read-only network, storage, backup and temperature telemetry where verified under ECO-45. Add a mini player with an optional visualiser and colours drawn from artwork.
- [Studio](docs/mockups/studio.png) previews Neon Horizon, Tokyo Midnight, Arctic Pulse, Solar Flare, Synthwave and Obsidian. Let users reorder tiles, pin favourites, hide sections and change wallpaper, motion, clock and sounds with a reset option.

### V2 · Household features

- Separate profiles, viewing history and favourites. Make calendar access and smart home integrations opt-in with per-profile visibility and ECO-55 review.

### Polish across releases

- Refine startup and focus transitions, animated counters and clock digits, remote hints, long-press pinning with a menu alternative, connectivity indicators, loading skeletons, optional night dimming, full-screen artwork and Easter eggs.

See the [shared milestones](../dev-swarm-os/docs/ecosystem-roadmap.md) for ECO-45 server and media gates, ECO-50 resilience and ECO-60 human approval against the exact commit and evidence.

## Proposed first implementation slice

The first simulator-first shell is implemented with remote navigation and mock dashboard data. Its dependency lock, typecheck, production build, desktop 1920×1080 keyboard flow, CLI packaging and IPK creation are verified. The app was opened from the built directory in the TV 22 simulator; rendering and the Services remote-navigation path were confirmed. The CLI works when pointed at the staged Electron runtime; see [webOS toolchain research](docs/research/webos-toolchain.md).

## Gaming module proposal

See [PC game streaming, emulator library, and remote desktop plan](docs/research/game-streaming-and-emulation.md). Use Sunshine on the workstation and a Moonlight client for transport. Keep PCSX2 and other emulators on the PC; use the NAS for archive/backup, with active disc images cached to the PC SSD. Switch emulation remains a later, optional research gate. Add PC Desktop as a separate session with Bluetooth keyboard/mouse support validated per connection route.

