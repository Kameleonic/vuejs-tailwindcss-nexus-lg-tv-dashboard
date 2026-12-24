# Compatibility and capability matrix

The Synthwave 24-second layered driving loop passed desktop Chromium 1920×1080 cadence (29.5–30 draws/s), 960×540 synchronous canvas budget (mean 0.355 ms, p95 0.50 ms), reduced-motion, toggle, and fallback checks on 2026-12-20. The app still targets `chrome87`; Chromium 108 and physical webOS TV 24 memory, thermal behaviour, and displayed frame rate remain unverified. [Measurements](PROGRESS.md)

The compact dashboard sidebar passed Chromium layout and directional keyboard checks at 1280×720 and 1920×1080. The production build targets Chromium 87. Physical LG testing is pending for this revision.

The five additional scene animations and miniature Studio preview passed short desktop Chrome 158 cadence and motion preference checks on 2026-12-17. Mean 960×540 synchronous canvas time was below 1 ms per scene. The app still targets Chrome 87. Chromium 108 and physical TV memory, thermal behaviour and displayed frame rate remain unverified. [Measurements](PROGRESS.md)

On 2026-12-17 desktop Chrome 158 averaged 30 draws/s for the driving rover and all other scenes at 1920×1080. Solar Flare uses decoded PNG plates and cached Canvas 2D sprites. Check texture memory, cold starts and sustained frame pacing on physical hardware before release.

The layered wallpapers use CSS polygon clipping, transforms and Canvas 2D. Desktop Chrome 158 passed short 1920×1080 cadence checks on 2026-12-16. Verify compositing cost and memory on the target TV before delivery. [Timing notes](PROGRESS.md)

The Neon Horizon orbit pass was checked on 2026-12-16 in desktop Chrome 158 at 1920×1080. All six themes averaged 30 canvas draws/s in short Home, Studio and idle samples. See PROGRESS.md for timing scope and earlier measurements.

On 2026-12-16, desktop Chromium 148 at 1920×1080 averaged approximately 30 canvas draws per second for each idle wallpaper in short samples. The Chrome 87 build passed. Chromium 108, webOS simulator performance, physical TV frame pacing and extended playback remain unverified.

Desktop Chromium preview and fullscreen were verified on 2026-12-14. No physical TV playback result is claimed. See [IPTV setup](docs/iptv.md).

Mission Control was tested with a Windows gateway and desktop browser on 2026-12-14. Rates use Windows netstat or Linux /proc/net/dev and require two samples. Linux, simulator and TV behaviour remain unverified. Storage measures the gateway working volume.

Weather Centre, animated skies, Studio and idle display were exercised in a desktop browser on 2026-12-14. Preferences use local browser storage. The idle display operates inside Nexus and leaves system power and OLED protection settings unchanged. No simulator or physical TV results for this update.

Gaming and PC Desktop preferences were exercised in a desktop browser on 2026-12-14. They require writable local storage to persist. Both modes still use manual launch actions. C2 playback and session continuity remain unverified. See the [research handover](docs/research/game-streaming-and-emulation.md).

Status is based on sources available on 2026-12-05. On 2026-12-06 the user reported TV Software Version `23.25.55`, and on 2026-12-12 confirmed **webOS TV 24** (LG web engine baseline: **Chromium 108**). Vite production builds continue to target `chrome87` (webOS TV 22 floor) for broad backward compatibility across webOS 22–24. “Documented” does not mean physically tested on this unit.

| Capability | Stock webOS TV 22 | Developer Mode | Root / HBC | External host or hardware | Current assessment |
| --- | --- | --- | --- | --- | --- |
| Vue/TypeScript ten-foot UI | Yes, packaged web app; compile for Chromium 87 | Install/debug IPK | Not required | Simulator on PC | Feasible, simulator and device validation required |
| Remote key navigation | Standard app input plus supported webOS APIs | Test on real device | Not required | Simulator includes remote control | Feasible; test Magic Remote and key behavior on TV |
| Dashboard/gateway API | Yes, network calls from app; protect credentials at gateway | Convenient LAN testing | Not required | Gateway must run elsewhere | Feasible subject to auth/CORS/TLS/network validation |
| IPTV HTTP/HLS playback | hls.js and Media Source Extensions, manual preview and fullscreen | Device validation outstanding | Not required | Public IPv4 HLS, opt-in private v2 import. Clear TS/fMP4/ADTS or standard AES-128 identity streams | Desktop browser tested. See [operator guide](docs/iptv.md) |
| IoT Home | Paired Nexus gateway API and local UI built for Chromium 87 | Install or update the Nexus IPK | Not required | Home Assistant and working device entities | Beko is listed before setup. Live Beko readings and LG remote behavior for this screen await physical verification. |
| DRM subscription streams | No DRM playback support | Not applicable | Not required | Provider authorization required | Unsupported |
| Local IPTV guide and favourites | Dashboard displays listings from the gateway. Favourites use device-local storage | Same dashboard | Not required | PowerShell 7 imports one local M3U/M3U8 playlist and optional XMLTV; default v1 omits stream links | Guide and manual preview implemented; automatic downloads, logo fetching, and multi-provider editing remain unsupported. [Operator guide](docs/iptv.md) |
| SMB/NFS browsing | Browser cannot directly mount SMB/NFS | Same | Root does not make a secure client mount a baseline | Gateway/indexer can access mounted share; TV consumes API/HTTP media | Feasible through adapter; NAS protocol/credentials to be verified |
| Media indexing/artwork/history | UI/API support | Same | Not required | Gateway storage/indexer | Feasible; avoid heavyweight transcoding/indexing on NAS |
| Transmission management | TV is a client only | Same | Not required | Transmission daemon on supported host | Feasible; RPC must stay LAN-only/authenticated |
| IPTV recording | Not a reliable TV-local capability | Same | Not required | Gateway writes authorized stream to NAS | Conditional on stream, rights, credentials, and tuner/recording rules |
| DVB-T2 PVR | Native tuner exposure not documented as a general app API | No guarantee | Potentially privileged/experimental | External USB/network tuner + TVHeadend on suitable Linux host | External route preferred; hardware/host compatibility needed |
| Native LG tuner / protected recordings | No general third-party tuner extraction interface established; built-in Time Machine behavior is model/input/region dependent | Experimental and risky | External tuner is alternative | Not a baseline feature; verify C2 manual/on-device menu |
| Home Assistant | App through local gateway/API; token should remain server side | Same | Not required | Home Assistant on LAN | Feasible as optional adapter |
| DevSwarm | App through optional adapter | Same | Not required | DevSwarm service | Feasible only if documented local API/auth exists; Nexus independent |
| CPU/memory/temp/process diagnostics | Some documented system/device information only | More device information via CLI during session | Broad system visibility may need root | Gateway host/NAS metrics | Capability-dependent; no complete stock TV metrics promise |
| Telemetry/privacy optimization | Router/DNS-level controls are possible outside TV | No general service-stop ability | Likely privileged and firmware-specific | Router/firewall is safer alternative | Use read-only network baseline first; reversible profiles only |
| Picture pipeline / α9 controls | LG settings APIs are limited; arbitrary ISP/DNN access not established | No assumption of privileged ISP access | Root does not guarantee hardware control | RTX workstation can process source before TV | Native changes experimental; external processing optional and latency/power unmeasured |
| PC game streaming | Original baseline: browser app lacks Moonlight's raw TCP/UDP transport; LG forum says WebRTC is limited to contracted partner apps | Community clients and Moonlight Web Stream require separate source, packaging and exact-device review; no install or streaming check claimed | Not in Phase 1 | Sunshine/bridge/native client feasibility remains open; HDMI client is an option | Launch broker in source (ADR 0013): Nexus opens native Moonlight TV with `host_uuid`/`host_app_id` from the gateway; device untested. [LG partnership response](https://forum.webostv.developer.lge.com/t/inquiry-regarding-webrtc-support-on-webos-tv/28059) · [Moonlight Web Stream alternative](https://github.com/MrCreativ3001/moonlight-web-stream) |
| PC remote desktop + keyboard/mouse | Original baseline kept desktop pixels outside Nexus pending transport review | Supported Bluetooth peripherals and remote input behavior need exact-device checks | Not in Phase 1 | Separate Sunshine desktop session; PC-paired or HDMI-client input are options to evaluate | Plan only; no embedded client or desktop session verified |
| PS2 / other emulator games | Do not run emulator on TV | TV remains a stream client | Not required | Run PCSX2/Dolphin/etc. on workstation; active game image on local SSD, NAS as archive/backup | Strong candidate; compatibility/performance is title-specific |
| Switch emulation | Not a TV workload | TV remains a stream client | Not required | Experimental PC-hosted adapter only after current project/license/security review | No emulator selected; ecosystem/compatibility is volatile; no games, keys, or firmware distributed |
| App distribution | LG Content Store after Seller Lounge QA/approval | Temporary sideload for development | Homebrew Channel is community route if compatible root exists | — | Store is possible but uncertain; Dev Mode not persistent |

## Home, weather and Music V1

- Desktop browser checks covered Home at 1280×720, Music aurora rendering, and Back navigation. Simulator behavior and physical TV input remain unverified for this slice.
- Clock and date follow the client device. Weather requires a reachable gateway and a configured default or a validated UK town. Live weather on the physical TV remains unverified.
- The Music visualiser responds to locally selected audio that the browser can decode. File selection, decoding, and audio analysis on the target webOS TV 24 firmware remain unverified.
- Spotify handoff uses LG's documented Application Manager launch method and the community-reported `spotify-beehive` ID. App installation, availability, and launch on the target webOS TV 24 firmware remain unverified. [LG Application Manager](https://webostv.developer.lge.com/develop/references/application-manager) · [Community app ID list](https://github.com/griches/lgtvremote-cli#supported-app-shortcuts)

## Platform facts and gates

- LG maps webOS TV 22 to Chromium 87 and **webOS TV 24 (confirmed target)** to **Chromium 108**. Vite continues to compile browser assets against `chrome87` as a safe compatibility floor while feature-detecting newer APIs; generic Chrome compatibility may still differ from webOS behavior.
- LG's current webOS CLI packages apps into IPK and installs/launches them. The modern Simulator is available for TV 22 and later, but does not support DRM and differs from actual hardware media behavior.
- Developer Mode must be extended manually while active and connected. On expiry/reboot conditions it turns off and removes apps installed through Developer Mode.
- The current ACG guide says ACG is unsupported on TV 25 and below. Do not apply the newer permission mechanism to TV 22; use only LG-documented app APIs and validate method availability.
- LG lists HTTP(S)/HLS and platform DRM support, but documents constraints on HLS tags and playback controls. Test each required media profile on the C2.
- Firmware software version and webOS TV SDK/platform version are different fields. Record both from TV Information before any deployment decision.

## Source references

- [LG web engine and web API](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)
- [LG SDK introduction](https://webostv.developer.lge.com/develop/tools/sdk-introduction)
- [LG Developer Mode app](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app)
- [LG Luna Service API overview](https://webostv.developer.lge.com/develop/references/luna-service-introduction)
- [LG ACG version support](https://webostv.developer.lge.com/develop/guides/acg-guide)
- [LG streaming and DRM support](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm)
- [LG simulator capabilities and limits](https://webostv.developer.lge.com/develop/tools/simulator-introduction)
- [LG Seller Lounge ecosystem](https://webostv.developer.lge.com/distribute/app-ecosystem)
- [RootMyTV project compatibility](https://github.com/RootMyTV/RootMyTV.github.io)
- [SlopBro project status](https://github.com/throwaway96/slopbro/blob/main/README.md)
- [Tvheadend requirements and topology](https://docs.tvheadend.org/documentation/installation/requirements)
- [D-Link DNS-320L product details](https://www.dlink.com/uk/en/support/product/dns-320l-sharecenter-2-bay-cloud-storage-enclosure)
- [D-Link DNS-320L end-of-life notice](https://supportannouncement.us.dlink.com/security/publication.aspx?name=SAP10482)
- [LG C2 product page](https://www.lg.com/uk/tvs-soundbars/oled-evo/oled48c26lb)
- [LG Time Machine support](https://www.lg.com/uk/support/product-support/troubleshoot/help-library/cs-CT00008386-20155536780187/)
- [NVIDIA RTX Video FAQ](https://nvidia.custhelp.com/app/answers/detail/a_id/5448/kw/full%20hd/related/1)
- [NVIDIA RTX Video SDK](https://developer.nvidia.com/rtx-video-sdk)
- [Moonlight FAQ and web-client limitations](https://github.com/moonlight-stream/moonlight-docs/wiki/Frequently-Asked-Questions)
- [Moonlight TV community client](https://github.com/mariotaku/moonlight-tv)
- [Sunshine official project](https://sunshine.lizardbyte.dev/)
- [PCSX2 requirements](https://pcsx2.net/docs/setup/requirements/)
- [PCSX2 game-image storage guidance](https://pcsx2.net/docs/troubleshooting/performance/)
- [LG Bluetooth device connection guide](https://www.lg.com/us/support/help-library/how-to-connect-a-bluetooth-device-to-your-lg-tv-CT10000018-20155394274758)
- [LG supported keyboard and mouse peripherals](https://www.lg.com/us/support/help-library/supported-keyboard-mouse-peripherals-CT10000018-20154860260996)
- [Moonlight TV keyboard/mouse input history](https://github.com/mariotaku/moonlight-tv/issues/107)
- [Moonlight PC direct mouse and keyboard support](https://github.com/moonlight-stream/moonlight-qt)

