# Phase 0 feasibility report

**Date:** 2026-12-05  
**Scope:** Repository/workstation inspection and source-backed feasibility research.  
**Status:** Consolidated Phase 0 report for review. Physical-device facts remain intentionally unverified.  
**Evidence limit:** No TV, NAS, router, tuner, or Home Assistant was queried. No build, install, benchmark, playback, or test was run.

## Executive assessment

Nexus TV is feasible as a **stock webOS client paired with a separate authenticated LAN gateway**. The TV can host the 10-foot UI, remote navigation, documented platform API calls, and native playback for supported authorized media. It is not the appropriate place for NAS indexing, torrenting, general filesystem access, recording orchestration, or a full service stack.

The likely best first slice is a simulator-first TV UI and mock gateway contract. Keep the DNS-320L on file-serving duty until its live Alt-F build and performance are measured. Put optional Transmission and TVHeadend on a suitable external host. This keeps product feasibility independent from rooting and tuner research.

The C2 launch platform is webOS 22 / Chromium 87, according to LG's platform table. Installed firmware may have changed; record both the firmware software version and webOS TV version before platform-specific actions. LG's Developer Mode is temporary and removes its installed apps when disabled. Long-term stock-device distribution through the LG Content Store is possible only through seller registration, submission, QA, and approval; it is not guaranteed.

## Task manifest

| ID | Workstream | Phase 0 output | Acceptance |
| --- | --- | --- | --- |
| P0-1 | Environment/repository | Inventory, blockers, no configuration changes | State exact discovered tools and missing/denied components |
| P0-2 | webOS app/platform | Browser, CLI, APIs, playback, distribution constraints | Cite LG docs; separate simulator from TV evidence |
| P0-3 | Root/privacy/picture pipeline | Compatibility boundary and safe alternatives | Exact firmware remains a hard gate; no rooting or system modification |
| P0-4 | NAS/gateway | Alt-F and DNS-320L service feasibility | No load recommendation without exact build and benchmark |
| P0-5 | IPTV/media/PVR | Sources, playback, tuner and recording boundaries | Authorized inputs only; identify external hardware paths |
| P0-6 | Architecture/risks | Feasible topology, capability classes, rollback/security risks | Stock app stays useful without optional integrations/root |
| P0-7 | Phase 0 docs | Report, architecture, roadmap and compatibility record | Findings and unknowns are reviewable before Phase 1 |

Parallel evidence-gathering is underway for webOS, NAS/PVR, and rooting/privacy/AI. Those workstreams are read-only and do not change device state.

## Environment and repository inspection

- Workspace was empty and had no `.git` directory. It is not yet a Git repository.
- Node `v26.14.0` and npm `11.21.3` are installed. `pnpm` and `git` commands are available.
- `webos`, `ares-package`, and `ares-install` were not found in PATH. LG currently recommends Node 14.15.1–16.20.2 for CLI installation; the installed Node 26 is outside that recommendation. Pin a compatible toolchain before installing the CLI in Phase 1.
- WSL exists but `wsl --status` failed with `Wsl/E_ACCESSDENIED`; no distro details were obtained. Phase 1 should either resolve with an approved host action or keep development on Windows.
- No TV/NAS firmware or model identifier was collected from the hardware. Reported model and firmware values remain owner-provided assumptions.

## Verified platform findings

### webOS application

- LG identifies webOS TV 22 as Chromium 87. The simulator is based on the platform Chromium version and includes a remote control, but it is not full hardware proof.
- LG's webOS CLI supports app packaging to IPK and device install/launch. The TV 22+ Simulator replaces the deprecated Emulator path.
- Simulator limitations include no DRM, differing audio/video specifications, missing media options, and unsupported Luna/webOS APIs. Codec, DRM, live tuner, and performance claims require testing on the real C2.
- LG's API service inventory is method/platform-specific. Use documented APIs and capability-detect; do not assume a Luna service accessible in a rooted shell is callable from a normal application. The newer Access Control Group system is not supported on webOS 25 or lower, so TV 22 uses the older access model.
- LG's platform media docs list HTTP/HTTPS and HLS support, with specific unsupported/partial HLS tags and restrictions on seeking/playback speeds. Validate each stream profile, redirects, audio, subtitles, and remote behavior.
- Developer Mode is a development path: session expires, requires an active connected TV to extend, and disables/removes sideloaded Developer Mode apps when turned off. LG Content Store distribution requires Seller Lounge registration, IPK/assets and documents, QA, and approval.

### Rooting boundary

The RootMyTV project states its exploit never worked on sets launched with webOS TV 22 (marketed as webOS 7) or 23. A newer community project, SlopBro, reports a broader range of webOS support, but has firmware-specific limits and does not establish applicability to this unit's unknown current software. Thus there is no verified root path for this C2. Do not infer compatibility from model year or an exploit's generic webOS range. Any later root decision requires exact Software Version and webOS TV Version, method/source review, recovery understanding, and explicit approval. Firmware downgrades and root procedures are prohibited in Phase 0.

### NAS and tuner architecture (preliminary)

- D-Link still hosts revision-specific DNS-320L A3 manuals, datasheet, and firmware files. Vendor materials list a 1 GHz CPU, 512 MB RAM, two SATA bays, and Gigabit Ethernet. The reported board/Alt-F state must be confirmed locally before selecting an image/package. Do not flash firmware in Phase 0.
- Alt-F documents SMB/Samba, NFS, filesystems, and add-on packages. Project material includes an Ax image and later says 320L/LW Ax support is complete, while earlier installation notes cite testing on A1. This is not enough to establish the installed A3 binary, kernel/libc ABI, package availability, or service stability. Confirm those read-only before considering packages.
- D-Link lists the product as end-of-service-life (2020); keep administration and file services LAN-only, with no WAN exposure.
- Tvheadend's official docs describe single-host and multi-host deployments, DVB-T2/IP sources, tuners, recording, and network streaming. A separate capable Linux host with a supported tuner/network tuner is the preferred PVR path. USB tuner pass-through, driver, antenna, concurrent mux, and recording throughput must be checked on that host.
- DNS-320L may serve media shares; do not assume enough CPU/RAM for modern indexing, FFmpeg, Tvheadend, or a multi-service gateway. Benchmark before installing anything.

### IPTV, providers, and rights

An IPTV module can parse user-authorized M3U/M3U8 and XMLTV feeds, manage accounts/favorites/regions, and request compatible streams. Provider adapters must respect credentials, region, subscription and redistribution/recording permissions. “Reachable URL” is not evidence of permission. DRM should use provider/LG-supported playback paths and cannot be bypassed. Do not scrape or publish international channels as part of the project; support user-configured, licensed providers and documented free-to-air sources. No country-specific commercial provider is yet cleared for a Nexus integration: each would need an official developer/API route, terms review, regional rights confirmation, and DRM compatibility review. This is an open research item, not a claim that no lawful services exist.

### Privacy, monitoring, and picture processing

No device-specific telemetry endpoints, service dependencies, CPU/memory metrics, temperature interfaces, or picture processor controls are established yet. A stock app should expose only documented read-only information. Begin privacy work with passive router-level traffic observation and reversible network controls; attribute endpoints before blocking. Optimization evidence for a newer 2025 model does not transfer to this C2. LG describes α9 Gen 5 AI picture features, but no public interface exposing the proprietary image-processing pipeline or models has been established; standard picture settings do not prove access to AI internals. NVIDIA's RTX Video documentation makes RTX VSR plausible on a Windows workstation, but does not establish a low-latency network relay or frame interpolation; quality, power, and end-to-end latency remain unmeasured. Keep it optional.

LG's UK Time Machine support material describes built-in recording as model/input dependent and with local playback limits. The exact regional 48C26LB capability needs its model manual and on-device menu confirmation; a TV app cannot assume it can extract native tuner recordings. Use an external tuner/PVR for recordings stored on NAS.

## Feature feasibility classes

| Class | Nexus TV capabilities |
| --- | --- |
| **Stock webOS app** | TV dashboard/UI, remote navigation, favorites/filters, documented Luna/system reads, local API client, supported HTTP/HLS playback. Actual platform/media behavior remains device-verified work. |
| **Developer Mode** | Temporary IPK sideload, Web Inspector, application lifecycle/debug tests, SDK device information. Not a persistent user distribution mechanism; expiration removes installed apps. |
| **Root / experimental** | System service changes, broader diagnostics, Homebrew Channel deployment, native tuner/service research. No method is verified for this current C2 firmware; treat as opt-in research only after exact firmware and recovery review. Root does not bypass DRM, provider rights, secure hardware, or proprietary image pipeline boundaries. |
| **External host/hardware** | Gateway, Transmission, filesystem mounts/indexer, SQLite, recording scheduler, TVHeadend, DVB-T2/network tuner, optional FFmpeg/GPU enhancement, HA/DevSwarm adapters. This is the recommended location for backend duties. |
| **Unknown/unsupported baseline** | Direct native LG tuner stream access; protected native recordings; arbitrary panel/α9 controls; full TV process/temperature/network diagnostics; persistent unofficial sideloading on unrooted set. |

## Recommended architecture

TV app is a thin Vue 3/TypeScript client built for Chromium 87. A local gateway handles provider credentials, feed refresh/validation, metadata, filesystem adapters, job scheduling, external service integration, and bounded file operations. The NAS exports SMB/NFS/HTTP-compatible media and stores recordings/downloads. An external Linux host with DVB hardware runs TVHeadend where required. See [architecture proposal](../architecture/proposal.md).

Choose static browser code that avoids newer APIs/polyfills unless verified against Chromium 87. Keep Node runtime services off the TV; official LG docs identify webOS 22 service Node as 12.21.0, a distinct and old runtime. Host gateway/tooling can use modern Node on a supported host.

## Risk register summary

| Risk | Likelihood / impact | Mitigation / gate |
| --- | --- | --- |
| Unknown TV firmware makes compatibility/root claims wrong | High / high | Capture exact Software Version and webOS TV Version before deployment/research gate |
| Developer Mode expiry removes app | High / medium | Treat as development only; investigate store approval and deployment lifecycle |
| TV supports some HLS but not provider's profile | Medium / high | Device tests per codec/container/tag/redirect/audio profile; no simulator-only acceptance |
| Stale Alt-F/package or A3 mismatch damages NAS availability | Medium / high | Read current firmware/build first; no flashing; backup and recovery plan before any later change |
| Weak NAS overloaded by gateway/transcoding/indexing | High / medium | Storage-first topology; benchmark candidate workload before moving any services |
| Playlist/URL SSRF or path injection | Medium / high | Allow-list hosts/networks, redirect revalidation, DNS/IP controls, fixed roots, no shell interpolation |
| Credential leak from IPK/logs | Medium / high | Keep secrets server-side; redact logs; rotate tokens; least privilege |
| Unlicensed stream/recording/redistribution | Medium / high | Authorized provider plugin model, user-configured sources, explicit rights boundary |
| Privacy service block breaks TV features | Medium / high | Passive baseline, dependency evidence, backups and reversible profiles; no system deletion |
| Root method unavailable or recovery uncertain | High / high | Root is non-goal until firmware/recovery proof; never downgrade/flash speculatively |
| Tuner host lacks drivers/concurrency/storage | Medium / medium | Check tuner chipset/driver/host and mux concurrency before acceptance |
| Unselected license blocks public source reuse/distribution | High / medium | Select license and review third-party licenses before publishing code |

The full evolving list is in [risk register](../security/risk-register.md).

## Alternatives and trade-offs

| Approach | Benefits | Costs / limits | Recommendation |
| --- | --- | --- | --- |
| TV-only app and services | Simple local topology | webOS app boundary, temporary Dev Mode, no direct SMB daemon/backend, limited service resources | Reject as backend architecture |
| TV client + gateway on DNS-320L | Low-power always-on, files local | Legacy 1 GHz/512 MB class device; exact A3 Alt-F binary, ABI and package health unknown | Storage-first; hold services pending inspection and benchmarks |
| TV client + workstation gateway | Strong resources, RTX available, easy development | Workstation must be awake; Windows/WSL setup unresolved | Best development prototype host; use WoL where safe |
| TV client + separate Linux mini-host | Stable service host, broad tuner support | Extra hardware and power/cost | Preferred eventual backend if workstation availability is poor |
| Native LG tuner | Avoid extra tuner | API/proprietary access unknown, protected/local-only recordings | Experimental only; never block product |
| External network/USB tuner + Tvheadend | Documented server/client architecture and standard PVR features | Tuner/host/driver/concurrency testing required | Preferred PVR route |
| Router-level privacy filtering | Reversible, avoids TV system modification | Can break network services; endpoint attribution needed | Start here with observe-only baseline |
| Root/system service changes | Potential extra access | Firmware-specific, system stability/recovery risk, uncertain benefit | Defer; do not include baseline |

## Acceptance criteria for Phase 0 completion

1. Independent research findings consolidated with primary sources and confidence/unknown labels.
2. Exact hardware-dependent unknowns are listed rather than presented as verified.
3. Every feature is classified by stock app, Developer Mode, root/experimental, or external hardware/host.
4. Architecture, security boundary, risk register, and gated roadmap are reviewable.
5. No device/network/firmware changes or fabricated measurements appear in the report.
6. Findings are presented for review before Phase 1.

## Source references

### Open-source candidates and licensing notes

| Project | Potential role | Phase 0 assessment |
| --- | --- | --- |
| [webOS Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel) | Optional community app manager on rooted webOS | MIT-licensed; this is deployment infrastructure, not a root method or LG-supported distribution channel. It has release notes and webOS 22-specific caveats; exact TV firmware compatibility remains unknown. |
| [Transmission](https://github.com/transmission/transmission) | External daemon controlled over RPC | Supports headless use and documents RPC. Upstream license permits GPLv2/GPLv3/future endorsed; do not assume an old Alt-F ARM package is current or ABI-compatible. Prefer a supported modern host. |
| [Tvheadend](https://github.com/tvheadend/tvheadend) | Optional external PVR/DVB/IPTV backend | Active source/docs and multi-host architecture; project code identifies GPLv3. Device-driver and tuner compatibility remain host-specific. |
| [Alt-F](https://sourceforge.net/projects/alt-f/) | Existing NAS firmware | Community firmware/package ecosystem for DNS devices; legacy hardware and version/revision mismatch are material risks. Do not flash or install packages based only on this research. |
| [RootMyTV](https://github.com/RootMyTV/RootMyTV.github.io) / [SlopBro](https://github.com/throwaway96/slopbro) | Rooting research references only | RootMyTV documents no support for TVs launched as webOS 22/23; SlopBro claims a broader but firmware-dependent range. Neither is authorization or a verified C2 method. Do not execute. |

This is an initial candidate inventory, not a complete software bill of materials or security/maintenance audit. Any code reuse requires reviewing the exact release, dependencies, license obligations, security posture, and support state. The Nexus project license has not been selected.

### LG primary documentation

- [Web API and web engine](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)
- [SDK introduction](https://webostv.developer.lge.com/develop/tools/sdk-introduction)
- [CLI installation](https://webostv.developer.lge.com/develop/tools/cli-installation)
- [CLI developer guide](https://webostv.developer.lge.com/develop/tools/cli-dev-guide)
- [Developer Mode app](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app)
- [Luna Service API introduction](https://webostv.developer.lge.com/develop/references/luna-service-introduction)
- [TV device information API](https://webostv.developer.lge.com/develop/references/tv-device-information)
- [Access Control Group guide](https://webostv.developer.lge.com/develop/guides/acg-guide)
- [Streaming protocol and DRM](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm)
- [Simulator introduction/limitations](https://webostv.developer.lge.com/develop/tools/simulator-introduction)
- [LG app ecosystem and Seller Lounge](https://webostv.developer.lge.com/distribute/app-ecosystem)
- [LG app approval process](https://webostv.developer.lge.com/distribute/app-approval-process)
- [LG OLED48C26LB product information sheet](https://www.lg.com/pt/lgecs.downloadFile.ldwf?DOC_ID=20220104154921&FILE_NAME=OLED48C26LB_PIS.pdf&GSRI_DOC=GSRI&ORIGINAL_NAME_b1_a1=OLED48C26LB_PIS%5B20220104013552805%5D.pdf&SPEC_DOWNLOAD=N&TC=DwnCmd)

### Device/software project sources

- [D-Link DNS-320L revision A downloads and datasheet](https://support.dlink.com.au/DNS-320L)
- [D-Link DNS-320L official product information](https://www.dlink.com/uk/en/support/product/dns-320l-sharecenter-2-bay-cloud-storage-enclosure)
- [D-Link end-of-life bulletin](https://supportannouncement.us.dlink.com/security/publication.aspx?name=SAP10482)
- [Alt-F project and supported services](https://sourceforge.net/projects/alt-f/)
- [Alt-F installation and board-test caveats](https://sourceforge.net/p/alt-f/wiki/How%20to%20Install/)
- [Tvheadend requirements/topology](https://docs.tvheadend.org/documentation/installation/requirements)
- [Tvheadend source and input types](https://github.com/tvheadend/tvheadend)
- [Transmission headless daemon guide](https://github.com/transmission/transmission/blob/main/docs/Headless-Usage.md)
- [Transmission RPC specification](https://github.com/transmission/transmission/blob/main/docs/rpc-spec.md)
- [RootMyTV README/compatibility warning](https://github.com/RootMyTV/RootMyTV.github.io)
- [SlopBro community project status](https://github.com/throwaway96/slopbro/blob/main/README.md)
- [webOS Homebrew Channel releases](https://github.com/webosbrew/webos-homebrew-channel/releases)
- [webOS Homebrew Channel license](https://github.com/webosbrew/webos-homebrew-channel/blob/main/LICENSE)
- [LG C2 product page](https://www.lg.com/uk/tvs-soundbars/oled-evo/oled48c26lb)
- [LG Time Machine support](https://www.lg.com/uk/support/product-support/troubleshoot/help-library/cs-CT00008386-20155536780187/)
- [NVIDIA RTX Video FAQ](https://nvidia.custhelp.com/app/answers/detail/a_id/5448/kw/full%20hd/related/1)
- [NVIDIA RTX Video SDK](https://developer.nvidia.com/rtx-video-sdk)

