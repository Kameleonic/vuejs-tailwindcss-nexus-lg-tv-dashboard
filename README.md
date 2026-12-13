# Nexus TV

Local-first media and system dashboard for LG webOS TVs, designed to work on stock devices wherever the platform permits.

**Status:** The dashboard and gateway have source implementations; physical TV, NAS and deployed LAN behavior remain unverified. See [progress](PROGRESS.md) for current source observations and historical evidence.

See [the Phase 0 feasibility report](docs/research/phase-0-feasibility.md), [compatibility matrix](COMPATIBILITY.md), [architecture proposal](docs/architecture/proposal.md), [risk register](docs/security/risk-register.md), [roadmap](ROADMAP.md), and [progress log](PROGRESS.md).

The proposed [PC game streaming, emulator, and remote desktop plan](docs/research/game-streaming-and-emulation.md) runs games/emulators and the desktop on the PC, with Moonlight streaming to the TV.

## Proposed deployment shape

The TV is a webOS client. A separate local gateway is intended to handle provider integrations, storage access, indexing, downloads, recordings, and external services. Windows is a staging host; the planned independent always-on server is separate from the sleeping main PC. The shared wired loft switch is intended to connect the server and both PCs, while the TV uses Wi-Fi. A Q558 is only a candidate; the DNS-320L remains storage-first until its firmware, CPU architecture, RAM, package availability, and measured capacity are confirmed.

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

- Historical Phase 1 work was confined to the browser/dashboard shell. No TV installation, rooting, firmware change, NAS firmware change, host-network change, or privileged action has been performed.
- Confirm the TV's **Software Version** and **webOS TV Version** before any compatibility-specific deployment or root research decision.
- Use legitimate, authorized media sources. Do not bypass authentication, geography, or DRM.
- Treat TV tuner/root access as experimental; do not make either a dependency of the stock-device product.
- Keep credentials out of the TV bundle and source history. Keep the gateway LAN-only and authenticated.
- Open-source license is undecided; do not publish or accept contributions under an assumed license.

