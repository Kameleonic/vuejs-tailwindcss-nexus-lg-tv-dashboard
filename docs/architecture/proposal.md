# Nexus TV architecture proposal

> Historical design; see [current progress](../../PROGRESS.md) and the shared [ecosystem plan](../../../dev-swarm-os/docs/ecosystem/README.md) for superseding source observations and target topology.

**Status:** Phase 0 proposal; implementation choices remain open until reviewed.

## System boundary

The webOS package is a presentation/control client. A separate local gateway owns integrations and filesystem access. The NAS is initially a storage target, not assumed to be a reliable application host. A more capable always-on Linux host or the Windows workstation can run gateway, Transmission, TVHeadend, and media indexing after capability/performance checks. The shared network context and NAS integration gates are recorded in [the DevSwarm-aligned NAS plan](nas-integration-plan.md).

```mermaid
flowchart TB
  subgraph TV[LG C2 · stock webOS app]
    UI[Vue 3 + TypeScript UI]
    NAV[Spatial navigation / Magic Remote]
    PLAY[webOS native media element]
    UI --> NAV
    UI --> PLAY
  end
  subgraph LAN[Trusted home LAN]
    API[Authenticated Nexus gateway]
    DB[(SQLite: settings, history, jobs)]
    MEDIA[Media indexer / metadata adapters]
    IPTV[Provider adapters + M3U/XMLTV]
    TOR[Transmission RPC adapter]
    PVR[Recording scheduler / TVHeadend adapter]
    HA[Home Assistant adapter]
    NAS[(DNS-320L shares)]
    TUNER[Optional external DVB-T2 tuner]
    API --> DB
    API --> MEDIA
    API --> IPTV
    API --> TOR
    API --> PVR
    API --> HA
    MEDIA --> NAS
    PVR --> NAS
    TOR --> NAS
    TUNER --> PVR
  end
  UI <-->|REST + optional WebSocket| API
  PLAY -->|authorized media URL| IPTV
  PLAY -->|gateway media URL for mounted shares| API
```

## Proposed responsibilities

| Component | Responsibility | Runtime location |
| --- | --- | --- |
| webOS app | Dashboard, remote interaction, provider/channel browsing, playback controls, job/status views | LG TV; static assets bundled in IPK |
| Simulator | Rapid interaction/API emulation | Development workstation; not proof of DRM, actual codec, or hardware performance |
| Gateway | Auth, capability registry, provider/storage/service adapters, API/WebSocket, audit records | Workstation initially or a verified low-power host |
| SQLite | Local settings, favorites, playback state, schedules, job metadata | Gateway host; backups and migration strategy required |
| DNS-320L | Media/recording/download storage via SMB/NFS; possible low-cost optional services only after benchmark | NAS |
| Transmission | Authorized torrent engine controlled through RPC | Gateway host, not the TV |
| TVHeadend | Optional tuner/PVR backend for external DVB/IP sources | Linux host with supported tuner or network tuner |
| Home Assistant / DevSwarm | Optional integrations behind adapters | Existing LAN services |

## Data and trust flows

1. TV authenticates to the local gateway; the gateway returns only the minimum user-authorized metadata and operation capability.
2. Provider adapters retrieve feeds on the gateway using credentials stored there. Treat playlists and EPG content as untrusted input.
3. Gateway media access uses configured share roots. It emits stable media identifiers and safe playback URLs; clients cannot choose arbitrary filesystem paths.
4. Playback ideally uses the TV's native media pipeline with authorized HLS/HTTP media. Transcoding is opt-in and only when a measured compatibility need exists.
5. Download and recording adapters accept identifiers and validated options, not shell strings or arbitrary destinations.

## Module decomposition

```mermaid
flowchart LR
  CORE[shared types + capability model]
  UI[dashboard / IPTV / media / downloads / PVR screens]
  PROVIDER[provider SDK]
  STORE[storage SDK]
  WEBOS[webOS platform adapter]
  GATEWAY[HTTP API + auth]
  JOBS[job and event service]
  ADAPTERS[Transmission / TVHeadend / HA / DevSwarm]
  CORE --> UI
  CORE --> PROVIDER
  CORE --> STORE
  CORE --> WEBOS
  UI --> GATEWAY
  GATEWAY --> JOBS
  GATEWAY --> ADAPTERS
```

Capabilities should be reported as discovered/available/unsupported/unknown at runtime. This prevents a dashboard control from implying support merely because a device family commonly offers an API.

## Playback and recording flows

```mermaid
sequenceDiagram
  participant User
  participant TV as webOS app/player
  participant GW as Gateway
  participant Source as Authorized provider / tuner backend
  participant NAS
  User->>TV: Select channel or programme
  TV->>GW: Request channel metadata and playback capability
  GW->>Source: Resolve authorized stream
  Source-->>GW: URL / session data
  GW-->>TV: Short-lived playback reference
  TV->>Source: Play using webOS media pipeline
  User->>TV: Schedule recording (if supported)
  TV->>GW: Create validated recording job
  GW->>Source: Start stream-copy capture / tuner recording
  Source->>NAS: Write within configured recording root
  GW-->>TV: Progress and completion/failure events
```

The exact redirect, signed URL, CORS, TLS, cookie, and player-session behavior must be established per provider. Prefer stream-copy over transcoding when the transport stream is compatible and recording is authorized.

## Network topology (proposed)

```mermaid
flowchart LR
  WAN((Internet)) --> FW[Home router / firewall]
  FW --> TV[webOS TV]
  FW --> PC[Gateway host]
  FW --> NAS[DNS-320L storage]
  FW --> HA[Home Assistant]
  PC -->|SMB/NFS outbound mount| NAS
  TV -->|authenticated local API| PC
  TV -->|authorized media stream| Provider[Provider endpoint]
  PC -->|outbound HTTPS only as needed| Provider
  Tuner[Optional DVB-T2 tuner] --> PC
```

No inbound internet port forwarding is proposed. LAN segmentation and firewall policy remain dependent on the actual router and must be reviewed before deployment.

## Torrent workflow (authorized content only)

```mermaid
sequenceDiagram
  participant UI as TV UI
  participant API as Gateway
  participant TR as Transmission daemon
  participant NAS as NAS download share
  UI->>API: Submit magnet or torrent file
  API->>API: Validate size, scheme, destination and policy
  API->>TR: Add torrent through authenticated RPC
  TR->>NAS: Download into configured incomplete directory
  TR-->>API: Progress / speed / state
  API-->>UI: Job status and allowed controls
  TR-->>API: Completion event
  API->>API: Index completed media within configured root
```

Transmission RPC is an internal adapter boundary, not a TV-exposed or public endpoint. Seed/download behavior and content rights are user-controlled and must comply with law and provider/source terms.

## Privileged service boundary

```mermaid
flowchart LR
  subgraph Unprivileged[Stock product path]
    UI[webOS app]
    API[Authenticated gateway]
    RO[Documented read-only platform adapter]
  end
  subgraph Optional[Explicitly gated experimental path]
    ROOT[Root / Homebrew adapter]
    AUDIT[Audit + backup + rollback gate]
  end
  UI --> API
  UI --> RO
  API -. no implicit privilege escalation .-> ROOT
  ROOT --> AUDIT
  AUDIT -->|only after exact firmware review and explicit opt-in| Device[TV system]
```

The stock app and gateway must not gain an implicit arbitrary-command API. Privileged operations are excluded until separately reviewed and approved.

## Deployment pipeline (proposal)

```mermaid
flowchart LR
  SRC[Source + lockfile] --> BUILD[Host build targeting Chromium 87]
  BUILD --> SIM[webOS TV 22 Simulator]
  SIM --> IPK[webOS CLI IPK package]
  IPK --> CHECK[Package / manifest / dependency review]
  CHECK --> DEV[Temporary Developer Mode smoke test]
  CHECK --> STORE[Optional Seller Lounge submission]
  DEV -->|manual session extension; app removed on expiry| DEV
  STORE -->|subject to LG QA and approval| RELEASE[LG Apps release]
```

Simulator, real-device, and store acceptance are separate evidence levels. A successful simulator run does not prove DRM, actual codec playback, network behavior, or device performance.

## Rooting decision tree (hard gates)

```mermaid
flowchart TD
  START[Exact model and region known?] -->|No| STOP[Stop: gather facts only]
  START -->|Yes| FW[Exact Software Version and webOS TV Version known?]
  FW -->|No| STOP
  FW -->|Yes| SRC[Primary/community source supports exact version?]
  SRC -->|No / unclear| DEFER[Defer root; stock app remains supported]
  SRC -->|Yes| REC[Recovery limits and rollback understood?]
  REC -->|No| DEFER
  REC -->|Yes| APPROVAL[Explicit user approval for reviewed procedure?]
  APPROVAL -->|No| DEFER
  APPROVAL -->|Yes| REVIEW[Separate safety review before any execution]
```

Phase 0 reaches the stop/defer state: no exact firmware was collected and no root action is authorized.

## Optimization rollback flow

```mermaid
flowchart TD
  BASE[Passive baseline + exact configuration backup] --> ATTR[Attribute service/domain and dependencies]
  ATTR --> PLAN[Document one reversible change, scope, expected benefit and side effects]
  PLAN --> APPROVE[Explicit approval for privileged/device change]
  APPROVE -->|No| HOLD[No change; keep baseline]
  APPROVE -->|Yes| APPLY[Apply one change with recorded before-state]
  APPLY --> VERIFY[Verify network, apps, HDMI/eARC, updates, standby and protected features]
  VERIFY -->|Failure or regression| ROLLBACK[Restore saved configuration]
  VERIFY -->|Pass with evidence| RECORD[Record measured outcome; retain rollback]
  ROLLBACK --> CHECK[Verify restored behavior]
```

No service block or system optimization is performed in Phase 0. Router-level filtering should begin in observe-only mode and use the same rollback discipline.

## Optional Gaming module

The proposed game-streaming/emulator design is detailed in [the gaming plan](../research/game-streaming-and-emulation.md). Games and emulators execute on the PC; the TV is a native Moonlight streaming client; the NAS stores library/archive and backup data. This is an optional module and does not require root or change the media gateway's baseline role.

```mermaid
flowchart LR
  NEXUS[Nexus TV Gaming UI] -->|catalog / user handoff| ML[Moonlight native client]
  PAD[TV or host controller] --> ML
  ML <-->|encoded video/audio + input| SUN[Sunshine on PC]
  SUN --> HOST[Allow-listed PC game / emulator]
  HOST --> SSD[(PC SSD: active image and save state)]
  NAS[(NAS archive / backup)] -->|user-controlled copy| SSD
```

## Architecture decisions to record before implementation

- **ADR-001 (proposed):** Split TV client from gateway to keep the TV thin and avoid unsupported filesystem/daemon duties.
- **ADR-002 (proposed):** Treat DNS-320L as storage-first pending exact Alt-F build, CPU/RAM/package inspection, and benchmark.
- **ADR-003 (proposed):** Target webOS 22/Chromium 87 for the initial build; capability-detect other platforms rather than silently assuming compatibility.
- **ADR-004 (proposed):** Keep root-only features outside the initial supported product and never make them a prerequisite.
- **ADR-005 (open):** Select repository license before public distribution.

