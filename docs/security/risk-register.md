# Risk register

Initial Phase 0 register. Likelihood is provisional until physical inspection and prototypes. Review before each phase gate.

| ID | Risk | Likelihood | Impact | Mitigation / acceptance evidence | Owner/gate |
| --- | --- | --- | --- | --- | --- |
| R-01 | Installed TV firmware differs from launch webOS 22 assumption | High | High | Capture Software Version and webOS TV Version; re-check every API/root claim against exact version | Before device-specific design |
| R-02 | Root capability incorrectly inferred from model | High | High | Firmware-specific primary/community source review; never use model alone; no root until recovery reviewed | Phase 6 only |
| R-03 | Developer Mode session expiry uninstalls app | High | Medium | Treat as temporary development; store path needs Seller Lounge review/approval | Distribution decision |
| R-04 | Specific HLS/codec/audio profile fails on C2 | Medium | High | Device test matrix; real TV playback acceptance; simulator result is not device proof | Phase 3 |
| R-05 | Untrusted playlist/EPG URL causes SSRF | Medium | High | Scheme/host allow-list, DNS pin/recheck, redirect revalidation, private/link-local range restrictions, time/size bounds | Gateway design review |
| R-06 | Download/recording path traversal or command injection | Medium | High | Fixed configured roots; generated IDs; no shell strings; restrictive service account | Gateway design review |
| R-07 | Provider/HA/NAS credential leaked in app package/log | Medium | High | Server-side secrets, redaction, minimal scopes, rotation and secret scanning | Before integrations |
| R-08 | NAS CPU/RAM/kernel/package mismatch causes instability | High | Medium | Identify A3 and Alt-F build; benchmark and resource caps; storage-only default | Before NAS service deployment |
| R-09 | NAS/TV/network service exposed beyond LAN | Medium | High | Firewall and bind-address checks; no public port forwarding; authenticated gateway | Deployment review |
| R-10 | Optimization blocks useful service or causes loss of function | Medium | High | Observe first; dependency map; config backup; reversible per-profile changes and rollback proof | Phase 5/6 |
| R-11 | Unsafe firmware/system partition change | Low | Critical | Prohibited for baseline; only explicitly reviewed opt-in action with recovery plan | Out of Phase 0 |
| R-12 | Native panel/thermal/OLED protection altered | Low | Critical | Explicitly prohibited, never expose controls | All phases |
| R-13 | Stream recording/redistribution breaches rights | Medium | High | Licensed provider agreement, user authorization and retention policy; no public relay | Before PVR |
| R-14 | External tuner/host cannot sustain concurrent muxes/recordings | Medium | Medium | Confirm chipset/driver/network and tuner concurrency; stream-copy benchmarks | Before PVR |
| R-15 | DevSwarm outage or credential compromise affects TV app | Low | Medium | Optional adapter, least privilege, gateway isolation; graceful unavailable state | Integration review |
| R-16 | Third-party project/dependency license incompatible with intended release | Medium | Medium | Select project license; inventory dependencies and source licenses before reuse/release | Phase 1 / release |
| R-17 | Current Node/toolchain incompatible with official webOS CLI | High | Low | Pin supported Node for CLI separately from modern app toolchain; avoid unverified global installs | Phase 1 |
| R-18 | WSL access restriction blocks planned Linux development path | Medium | Low | Diagnose via approved OS setup or continue on Windows; do not alter host configuration in Phase 0 | Phase 1 |
| R-19 | Unofficial webOS game-streaming client is incompatible, unstable, or removed when Developer Mode expires | Medium | Medium | Treat as a temporary proof only; verify C2 behavior and retain an external HDMI client fallback | Gaming proof of concept |
| R-20 | Stream latency, Wi-Fi congestion, decoder behavior, or controller mapping makes games unpleasant | Medium | Medium | Measure with a wired-LAN 1080p60 baseline on actual C2 before expanding quality targets | Gaming proof of concept |
| R-21 | NAS random-read latency harms emulator performance or writes corrupt game state | Medium | Medium | Cache active images and saves to PC SSD; NAS is archive/backup; test any network-hosted image read-only | Emulator integration |
| R-22 | Emulator bundle or game-image workflow creates rights, malware, or supply-chain exposure | Medium | High | No bundled copyrighted data/keys/firmware; review emulator source, release provenance, license and supported game sources before listing | Per-emulator review |
| R-23 | Remote desktop stream exposes an unlocked personal PC session or permits unintended control | Medium | High | Require client pairing, authenticated local host UI, fixed desktop app entry, LAN-only access, session locking and an explicit disconnect path | Desktop-mode review |
| R-24 | webOS intercepts keys or mouse movement is too imprecise for desktop tasks | Medium | Medium | Test BT/USB input on the C2; pair peripherals to PC or external HDMI client if input forwarding is incomplete | Desktop proof of concept |

