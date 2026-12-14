# Media transcode service in an isolated VM (concept)

Status: concept, 2026-12-13. Not built. No VM has been created and no NAS or TV configuration has changed. Every claim below is either a verified local fact (marked **verified**) or a proposal to test.

## Goal

A mini PC on the LAN transcodes library files that the TV cannot play directly, then streams the result to the TV through the existing authenticated gateway. The transcoder runs in an isolated VM so that a malformed file, a codec bug or a compromised encoder cannot reach the NAS admin path, the internet, or the rest of the workstation.

## What the TV needs

- **verified** The webOS TV (Chromium 108) refuses a fragmented MP4 set as a plain `<video src>` (`MEDIA_ELEMENT_ERROR: Format error`). The same stream plays through Media Source Extensions (MSE). The dashboard's MSE player (`apps/dashboard/src/media/fmp4-mse.ts`) is the playback path.
- **verified** On the TV, `MediaSource.isTypeSupported` returns true for H.264 High profile up to level 5.1 (`avc1.640033`), and for Baseline and Main. The codec limit is therefore not the first problem to solve.
- Proposed output: fragmented MP4, H.264 High profile at level 4.0 or 4.1, at most 1920×1080, AAC-LC stereo, with `frag_keyframe+empty_moov+default_base_moof` as used for the C31 feed.
- Files that already play natively (H.264 + AAC in MP4) should be served directly, not transcoded. Mkv should be remuxed or transcoded, because webOS is not expected to play it.

## Proposed architecture

```
NAS share (read-only, SMB)
   │  one read-only mount, credentials in a root-only file in the VM
   ▼
┌──────────────── isolated VM (Linux guest) ────────────────┐
│ gateway (auth, opaque IDs, sessions)                       │
│ probe (ffprobe) → decide direct / remux / transcode        │
│ transcoder (ffmpeg, unprivileged user, fixed argument list)│
│ output: fMP4 to gateway feed route, no files on the share  │
└────────────────────────────────────────────────────────────┘
   │ LAN only, token-gated
   ▼
TV (MSE player)
```

Design rules:

1. **No client-supplied paths or ffmpeg arguments.** The TV sends an opaque ID. The gateway resolves it to a file in the library catalogue and builds the ffmpeg argument list in code.
2. **Read-only input.** The share is mounted read-only. The transcoder writes only to a size-limited scratch area in the VM.
3. **Concurrency limit.** One or two transcodes at a time. A second request gets a clear busy error, not a queue that grows.
4. **Timeouts and cleanup.** Idle sessions end, ffmpeg is killed when the client disconnects, and scratch files are removed.
5. **Network.** The VM has one virtual NIC with no internet route. Outbound traffic is limited to the NAS SMB port and, later, a metadata API through an allowlist.

## Hosting options

| Option | What it proves | Hardware encode | Notes |
|---|---|---|---|
| Hyper-V VM on this workstation | Isolation, the pipeline, MSE on the TV, the probe/transcode policy | No. Hyper-V does not pass through the GPU | **verified** Hyper-V is enabled here; no VirtualBox installed. Use software `libx264` in the VM. |
| Native Linux on the mini PC | Real throughput and Quick Sync (`h264_qsv`) | Yes, if the iGPU works on the chosen OS | The proposed i3-8100 has Intel UHD 630, which supports Quick Sync. Hardware is not final. |
| Linux hypervisor on the mini PC (for example Proxmox) with iGPU passthrough | Quick Sync inside an isolated VM | Maybe | Passthrough of the Intel iGPU must be tested on the exact board. Treat as unverified until tested. |

This workstation has an NVIDIA RTX 2080 SUPER with `h264_nvenc`. That is useful for a host-side throughput baseline, but it is not the mini PC and not inside the VM.

## Test plan (gates)

1. **Host baseline (no VM).** Measure `libx264` and `h264_nvenc` speed for 1080p at the chosen preset, using a licensed or self-made sample. Record fps relative to real time.
2. **VM build.** Create a Linux guest with a fixed memory and CPU allocation, a single virtual NIC on a private switch, and no default route to the internet. Verify with `ip route` and a connectivity test.
3. **NAS read path.** Mount the share read-only from the VM. Confirm that writes fail. Confirm that the NAS admin page is unreachable from the transcoder account. Use disposable sample files only.
4. **Probe and policy.** Run `ffprobe` on a corpus of files (mp4 H.264, mp4 HEVC, mkv H.264, mkv HEVC, multiple audio tracks). Check that the policy picks the right route for each.
5. **Transcode benchmark in the VM.** Software encode at 1080p, one stream and then two. Record real-time factor and CPU use.
6. **TV playback.** Serve one transcoded file through the gateway feed route and the MSE player. Check it on the TV with the Ryzen workstation's inspector method (`ares-inspect`), reading the video element state. Repeat with a seek.
7. **Isolation tests.** From the VM: no internet, no route to other workstation services, gateway reachable only with a paired token, ffmpeg runs as an unprivileged user, a deliberately malformed file fails without taking down the gateway.
8. **Mini PC port.** Repeat steps 5 and 6 on the chosen mini PC with Quick Sync, and record the result against the software baseline.

## Risks and open questions

- Software encode in a VM may not keep up with two 1080p streams on a four-core guest. Measure before committing to the hardware.
- Quick Sync inside a VM depends on the hypervisor and board. Native Linux is the safer production path.
- Storing transcoded output is tempting but adds disk and wear. Start with on-demand streaming and no cache.
- Metadata lookups (cover art, IMDb-style data) need an outbound allowlist. That conflicts with the no-internet rule, so they should run on the gateway host, not the transcoder VM.
- Licensing and rights for the content are the user's responsibility. Nothing here distributes or ships media.
- The NAS SMB access path is still unverified; the earlier share listing was denied.

## Decisions needed before building

- Confirm Hyper-V on this workstation as the first VM host, and the guest OS (Linux is assumed).
- Confirm the mini PC hardware before the production design is fixed.
- Choose the first read-only share and the credential handling for it.
