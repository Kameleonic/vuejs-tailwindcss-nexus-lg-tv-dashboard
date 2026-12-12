# Nexus TV

Local-first media and system dashboard for LG webOS TVs, designed to work on stock devices wherever the platform permits.

**Phase:** 1 — dashboard shell implementation. Dependencies are locked; typecheck, production build, desktop browser inspection, and local IPK packaging pass. The dashboard has also been opened and smoke-checked in the webOS TV 22 simulator. Physical TV and NAS validation remain outstanding. No television or NAS configuration has been changed.

See [the Phase 0 feasibility report](docs/research/phase-0-feasibility.md), [compatibility matrix](COMPATIBILITY.md), [architecture proposal](docs/architecture/proposal.md), [risk register](docs/security/risk-register.md), [roadmap](ROADMAP.md), and [progress log](PROGRESS.md).

The proposed [PC game streaming, emulator, and remote desktop plan](docs/research/game-streaming-and-emulation.md) runs games/emulators and the desktop on the PC, with Moonlight streaming to the TV.

## Proposed deployment shape

The TV is a webOS client. A separate local gateway handles provider integrations, storage access, indexing, downloads, recordings, and external services. The gateway may initially run on the Windows workstation; the DNS-320L remains storage-first until its firmware, CPU architecture, RAM, package availability, and measured capacity are confirmed.

```mermaid
flowchart LR
  TV[LG C2 · webOS client] -->|local authenticated HTTPS/API| GW[Local Nexus gateway]
  GW --> NAS[DNS-320L · SMB/NFS storage]
  GW --> TR[Transmission adapter]
  GW --> HA[Home Assistant]
  GW --> TVH[Optional TVHeadend host + DVB tuner]
  GW --> DS[Optional DevSwarm adapter]
  TV -->|native supported media playback| SRC[Authorized IPTV / local HTTP media]
```

## Guardrails

- Phase 1 work is confined to the browser/dashboard shell. No TV installation, rooting, firmware change, NAS firmware change, host-network change, or privileged action has been performed.
- Confirm the TV's **Software Version** and **webOS TV Version** before any compatibility-specific deployment or root research decision.
- Use legitimate, authorized media sources. Do not bypass authentication, geography, or DRM.
- Treat TV tuner/root access as experimental; do not make either a dependency of the stock-device product.
- Keep credentials out of the TV bundle and source history. Keep the gateway LAN-only and authenticated.
- Open-source license is undecided; do not publish or accept contributions under an assumed license.

