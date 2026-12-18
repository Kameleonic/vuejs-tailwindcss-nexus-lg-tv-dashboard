# PC game streaming and emulator library plan

## 2026-12-18 handoff · Game launch broker

Choosing a game on the Gaming screen now opens native Moonlight TV straight into it. See [ADR 0013](../adr/0013-pc-game-launch.md) for the source evidence, contract, configuration and open device gates. Next: install Sunshine and wire the PC with the [GS-4 runbook](../gaming-setup.md), then a Developer Mode test on the TV (GS-5), both only with the user's approval.

## 2026-12-14 handoff · Phase 1 PC controls

**Implemented in the dashboard.** Open `/settings/gaming` or `/settings/desktop` from Settings or the respective section. Each mode saves its first manual launch button (Moonlight, HDMI 1 or HDMI 2) and guide visibility independently. See [ADR 0006](../adr/0006-pc-preferences.md) for storage and [progress](../../PROGRESS.md) for verification.

| File | Responsibility |
| --- | --- |
| `apps/dashboard/src/views/PcSettingsView.vue` | Shared page rendered in Gaming or Desktop mode; edits a mode-specific local preference. |
| `apps/dashboard/src/data/pcPreferences.ts` | Validate, read, save, and reset isolated Gaming/Desktop browser preferences. |
| `apps/dashboard/src/views/PcHandoffView.vue` | Show host status and user-selected manual Moonlight/HDMI actions; respect preferred choice and guide visibility. |
| `apps/dashboard/test/pc-preferences.test.ts` | Cover defaults, mode isolation, malformed storage, save, and per-mode reset. |

## Next agent checklist

1. Add read-only diagnostics for secure context, H.264 VideoDecoder configuration, MSE, audio output and input availability. Distinguish API presence from successful decoding. Record browser, simulator and physical C2 results separately.
2. Review authentication and input boundaries before testing a LAN bridge. [LG limits WebRTC to partner apps](https://forum.webostv.developer.lge.com/t/inquiry-regarding-webrtc-support-on-webos-tv/28059). Evaluate [Moonlight Web Stream over WebSockets](https://github.com/MrCreativ3001/moonlight-web-stream) alongside native client feasibility. Measure 1080p60 SDR latency and audio sync before recommending either.
3. Keep host selection, presets and session controls separate by mode. Confirm before replacing an active session. Keep the manual path available. No installation or deployment is authorised by this plan.
4. Run `npm run typecheck`, `npm test` and `npm run build` from the repository root. Repeat the isolation check in [progress](../../PROGRESS.md) and update the roadmap, compatibility matrix and changelog with actual evidence.

## Original proposal and fallback

Earlier statements below about never embedding a stream are the original native-client baseline, not a resolved feasibility result. Revisit only after the gates above; no in-app transport is approved by this handoff.

**Status:** Proposed product workstream; no software installed and no ROMs or game data inspected.  
**Target:** LG OLED48C26LB, with exact installed firmware still unconfirmed.

## Recommendation

Add a **Gaming** module, but keep all game execution on the workstation. The PC runs ordinary PC games and console emulators; the TV receives the live audiovisual stream and sends controller input back through a streaming client. The DNS-320L is a file source/archive, not an emulator or game-streaming host.

**Original native-client baseline:** Use a separate native game-streaming client rather than implement Moonlight/GameStream in Nexus's Vue browser app. Moonlight's FAQ describes raw TCP/UDP requirements for its protocol. A community Moonlight TV client exists for webOS, but is not an official LG client and requires a controlled compatibility review. The newer browser-stream alternative and LG's contracted-partner restriction are summarized in the dated handoff above.

Proposed first targets: PC games, PlayStation 2 via PCSX2, and a separate full-desktop session for general PC use. Add a general emulator catalog/launcher contract so additional systems can be registered without changing the streaming transport. Nintendo Switch emulation remains experimental and separately gated: the emulator ecosystem and legal/support status are volatile, so select no emulator until a current upstream, trusted release, license, firmware/game-input requirements, and game-by-game compatibility have been reviewed.

## Remote desktop mode

**Original remote-desktop baseline:** Add a **PC Desktop** tile next to **Games**. It requests a configured Sunshine desktop session and opens it in Moonlight. The session streams the PC display and returns keyboard/mouse input; the baseline kept remote pixels outside the Nexus Vue page pending transport feasibility and distribution review.

### Keyboard and mouse options

1. **Bluetooth combo paired with the C2:** LG documents Bluetooth input devices such as keyboards, gamepads, and mice for supported models. Moonlight TV can forward keyboard/mouse input, but community reports document intercepted system keys, a lost numpad key, and imprecise mouse behavior. Treat this as a testable convenience option, not a guaranteed desktop workstation experience.
2. **Bluetooth combo paired with an HDMI Moonlight client:** A small PC/Android client at the TV is the preferred fallback for full desktop work. The Moonlight PC client documents direct mouse control, pointer capture, and forwarding system shortcuts. Pair the peripherals to that client; it forwards their input to Sunshine on the workstation.
3. **Bluetooth combo paired directly with the workstation:** Simplest if the workstation is within reliable Bluetooth range. Video still streams to the TV, while the keyboard/mouse communicate directly with the host.
4. **USB wireless receiver:** Another option for a supported receiver, connected to the TV or HDMI client. LG notes device compatibility varies; TV-side USB device access is for system-recognized peripherals and is not a general USB API for Nexus apps.

Prefer a keyboard with an integrated touchpad for sofa use, or a compact keyboard plus mouse on a lapboard. Do not select a specific product until the actual input route is tested.

```mermaid
sequenceDiagram
  participant User
  participant Nexus
  participant Client as Moonlight client
  participant Host as Sunshine desktop on PC
  participant Input as Bluetooth keyboard/mouse
  User->>Nexus: Choose PC Desktop
  Nexus-->>User: Handoff to configured desktop stream
  Client->>Host: Pair and request desktop session
  Host-->>Client: Encoded desktop video/audio
  Input->>Client: Keyboard / pointer events
  Client->>Host: Forward input
  Host-->>User: PC responds on TV display
```

The Nexus control surface must expose only a preconfigured desktop session, not arbitrary processes or commands. Keep Sunshine authenticated and LAN-only. A streamed desktop can reveal an unlocked PC session; lock the host when the session ends and do not expose it through WAN port forwarding.

## Where each workload runs

| Workload | Recommended location | Rationale |
| --- | --- | --- |
| PC games | Workstation | Existing target hardware; Sunshine supports a PC host and hardware encoding across NVIDIA/AMD/Intel. Actual Windows, GPU and driver state is not yet verified. |
| PS2 emulator | Workstation, using PCSX2 | PCSX2 publishes current x86-64/AVX2 and GPU requirements. The stated Ryzen 7 7800X3D/RTX 2080 SUPER should be checked against installed OS, drivers, RAM and actual game; do not treat owner-provided specs as verified. |
| Switch emulator | Workstation, experimental | Avoid claiming universal compatibility or recommending a particular emulator before current source, release provenance, license, firmware/game requirements and legal boundaries are reviewed. The TV and NAS are not targets. |
| Game image/ROM library | NAS archive, optionally mirrored to PC SSD | Treat the NAS as bulk storage and backup. PCSX2 documents latency penalties from ISO random reads and recommends SATA/M.2 storage. Therefore copy/cache active images to a local SSD for play; optionally test NAS-hosted reads per system and title. |
| Saves, shader caches and emulator state | Local PC first, backed up to NAS | Keep active state local to avoid network stalls/corruption during play. Use a controlled backup/sync path with conflict handling; do not let the TV write arbitrary share paths. |
| Video/audio stream and input | Sunshine host on PC ↔ Moonlight client on TV | Sunshine captures/encodes the running host app; Moonlight decodes the stream and carries controller input. Prefer a wired LAN for the initial latency baseline. |
| General PC desktop | Sunshine desktop entry on PC ↔ Moonlight client | A distinct user-selected session, separate from a game/emulator. For accurate mouse and complete keyboard shortcuts, pair input to the PC or an HDMI Moonlight PC client if the webOS path is incomplete. |

## Architecture

```mermaid
flowchart LR
  subgraph TV[LG C2 · client]
    NX[Nexus Gaming catalogue / status]
    ML[Moonlight TV native client]
    PAD[Controller paired to TV or host]
  end
  subgraph PC[Workstation · execution host]
    SUN[Sunshine host / hardware encoder]
    LAUNCH[Allow-listed launcher entries]
    GAMES[PC games]
    EMU[PCSX2 / optional emulator adapters]
    SSD[(Local SSD: active images, saves, caches)]
  end
  NAS[(DNS-320L: archive / backup shares)]
  NX -->|catalog and user-selected launch intent| ML
  ML <-->|video/audio stream + controller events| SUN
  SUN --> LAUNCH
  LAUNCH --> GAMES
  LAUNCH --> EMU
  LAUNCH --> DESKTOP[PC Desktop session]
  EMU --> SSD
  PC <-->|user-controlled copy/backup over SMB/NFS| NAS
  PAD --> ML
```

The Nexus UI should not become a generic remote shell. The baseline first version shows configured host/emulator entries and user-managed status, then hands off to Moonlight or shows pairing/launch guidance. If a future cross-app launch integration is considered, it must use a documented webOS API and a fixed allow-list of host application IDs. It must never accept arbitrary executable paths, command strings, or ROM paths from the TV.

```mermaid
sequenceDiagram
  participant User
  participant Nexus as Nexus Gaming UI
  participant ML as Moonlight client
  participant Sun as Sunshine on PC
  participant Emu as PC game / emulator
  participant NAS as NAS share
  User->>Nexus: Choose a configured game/system
  Nexus-->>User: Show PC-ready / unavailable status
  User->>ML: Connect and select configured Sunshine app
  ML->>Sun: Pair/authenticate and request stream
  Sun->>Emu: Start allow-listed app entry
  Emu->>Emu: Read active game image from local SSD
  User->>ML: Send controller input
  ML->>Sun: Controller events
  Sun->>Emu: Virtual/host gamepad input
  Emu-->>Sun: Rendered frames + audio
  Sun-->>ML: Encoded stream
  ML-->>User: TV playback
  NAS-->>Emu: Optional user-managed copy/restore of owned image
```

## webOS client options

1. **Community Moonlight TV IPK in Developer Mode** — lowest-cost first proof on the target TV, provided its current release supports the installed webOS/firmware, decoder, input device, and audio route. Developer Mode expires and removes its installed apps; accept that only for testing.
2. **Separate HDMI client running an official Moonlight client** — preferred persistent fallback. This avoids relying on an unofficial webOS native client or root. It adds a device and HDMI input; check controller and HDMI-CEC behavior.
3. **Nexus-owned or LG Store client** — baseline later option only if native app APIs, packaging rights, store policy, support burden, and approvals are viable. Reassess browser transport using the dated handoff above; the cited alternative does not prove webOS compatibility or approval.
4. **Root/Homebrew** — not part of the plan's baseline. Do not root or install via HBC until exact firmware is confirmed, the method and recovery limits are reviewed, and the user explicitly approves.

## Compatibility and performance plan

- First establish the stream path at 1080p60 SDR using a supported H.264 profile and stable controller. Only then test higher resolution/frame rate, HEVC, HDR, surround audio, suspend/resume, and network recovery.
- LG's webOS 22 media table lists supported codecs and device-class bitrate limits, but this does not prove a particular Moonlight native client uses the same decoder path or that the C2 handles a chosen profile. Confirm on the actual set.
- PCSX2 advises local SATA/M.2 storage because disc-image access mirrors small, latency-sensitive reads. NAS storage can be the library/backup origin; cache the active image to local SSD, then benchmark whether network streaming works acceptably for a specific system and title.
- Game/system support is title-specific. Record emulator/version, graphics backend, resolution scale, game ID/hash, stream profile, average/1% low frame rate, encode/decode/network latency, dropped frames, audio issues, and controller mapping.
- Preserve the TV's Game Optimizer/Game Mode settings manually during evaluation; do not change panel, thermal or OLED-protection behavior. Compare input/stream latency with equivalent settings.
- Keep local-LAN streaming first. Internet streaming and WAN exposure are out of scope; do not expose Sunshine's administration or stream ports to the internet as part of this module.

## Legal, security, and preservation boundaries

- Nexus will not distribute game images, console firmware, encryption keys, BIOS files, or instructions to bypass access controls. The user supplies data they are authorized to use; applicable rights vary by jurisdiction.
- Store passwords and pairing credentials only in the host/client's supported secure storage. Do not copy them into the TV bundle, logs, or Nexus gateway database unless a specific reviewed integration requires it.
- Keep Sunshine on the trusted LAN and its administration interface local and authenticated. Pair clients deliberately. Do not add arbitrary remote process execution.
- ROM library scanning reads filenames/metadata only and stays in configured directories. No scraping, downloader, or internet archive integration is planned for copyrighted game content.
- Treat saves as valuable state: local writes, backup policy, version/conflict handling, and restore procedure before any automated sync.

## Acceptance gates

1. Confirm workstation CPU/GPU/RAM/OS/driver and actual network topology without changing TV/NAS firmware.
2. Review the exact Moonlight TV source/release, license (GPL-3.0), webOS 22 compatibility notes, and install/rollback behavior.
3. With explicit approval, run a temporary Developer Mode smoke test on the C2; separately test HDMI-client fallback if TV decoding/input is poor.
4. Validate controller pairing, 1080p60 SDR stream stability, wake/reconnect, input latency, audio, and stream recovery on the actual TV.
5. Test a lawful PCSX2 image from local SSD; compare an optional NAS source copy without altering the source. Record per-game results.
6. Only then consider the Switch emulator adapter, after independent project/rights/security review and a small title-specific compatibility matrix.
7. Keep this module useful if the TV Moonlight client or an optional emulator is absent.

## Source references

- [Moonlight FAQ: client platforms, web client limitation, and LAN/WAN notes](https://github.com/moonlight-stream/moonlight-docs/wiki/Frequently-Asked-Questions)
- [Moonlight TV community client](https://github.com/mariotaku/moonlight-tv)
- [Moonlight TV install guide](https://github.com/mariotaku/moonlight-tv/wiki/Installation-Guide)
- [Moonlight TV compatibility status](https://github.com/mariotaku/moonlight-tv/wiki/Compatibility-Status)
- [Moonlight TV input shortcuts](https://github.com/mariotaku/moonlight-tv/wiki/Input-Shortcuts)
- [Moonlight TV keyboard/mouse issue history](https://github.com/mariotaku/moonlight-tv/issues/107)
- [Current Bluetooth keyboard forwarding report](https://github.com/mariotaku/moonlight-tv/issues/608)
- [LG Bluetooth device connection guide](https://www.lg.com/us/support/help-library/how-to-connect-a-bluetooth-device-to-your-lg-tv-CT10000018-20155394274758)
- [LG supported keyboard and mouse peripherals](https://www.lg.com/us/support/help-library/supported-keyboard-mouse-peripherals-CT10000018-20154860260996)
- [Moonlight PC input features](https://github.com/moonlight-stream/moonlight-qt)
- [Sunshine official project and host overview](https://sunshine.lizardbyte.dev/)
- [Sunshine configuration and application entries](https://docs.lizardbyte.dev/projects/sunshine/latest/md_docs_2configuration.html)
- [LG webOS 22 audio/video formats](https://webostv.developer.lge.com/develop/specifications/video-audio-220)
- [PCSX2 system requirements](https://pcsx2.net/docs/setup/requirements/)
- [PCSX2 performance/storage guidance](https://pcsx2.net/docs/troubleshooting/performance/)
- [Dolphin performance/system requirements](https://dolphin-emu.org/docs/guides/performance-guide/)

