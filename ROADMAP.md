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
| 3B. Gaming module (proposed) | PC game streaming and a PC-hosted emulator catalogue, with PC-local active images and NAS library/backup | Test Moonlight TV on the actual C2 or use an HDMI client; prove controller/latency/audio; review per-emulator licensing, rights and title compatibility. No ROM distribution or TV/NAS-side emulation. |
| 3C. PC desktop mode (proposed) | Full PC desktop streaming from Sunshine through Moonlight, with keyboard/mouse input | Test Bluetooth/USB peripherals on the C2; confirm pointer accuracy, system-key forwarding and session locking. Prefer PC-paired input or an HDMI client if TV input is incomplete. |

## Proposed first implementation slice

The first simulator-first shell is implemented with remote navigation and mock dashboard data. Its dependency lock, typecheck, production build, desktop 1920×1080 keyboard flow, CLI packaging and IPK creation are verified. The app was opened from the built directory in the TV 22 simulator; rendering and the Services remote-navigation path were confirmed. The CLI works when pointed at the staged Electron runtime; see [webOS toolchain research](docs/research/webos-toolchain.md).

## Gaming module proposal

See [PC game streaming, emulator library, and remote desktop plan](docs/research/game-streaming-and-emulation.md). Use Sunshine on the workstation and a Moonlight client for transport. Keep PCSX2 and other emulators on the PC; use the NAS for archive/backup, with active disc images cached to the PC SSD. Switch emulation remains a later, optional research gate. Add PC Desktop as a separate session with Bluetooth keyboard/mouse support validated per connection route.

