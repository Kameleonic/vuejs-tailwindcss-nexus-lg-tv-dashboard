# Nexus gateway

The Node HTTP gateway defaults to `127.0.0.1:8787`. Source supports pairing, status adapters, a media library and doorbell controls; see [progress](../../PROGRESS.md) for source observations and evidence. The [first-slice ADR](../../docs/adr/gateway-loopback-first-slice.md) is historical and superseded for LAN access by [ADR 0003](../../docs/adr/0003-authenticated-doorbell-media-proxy.md), which covers the authenticated doorbell media proxy and persistent one-time TV pairing. Live LAN and physical-device behavior remain unverified.

## Start locally

From the repository root, run `npm run gateway:start`; stop with Ctrl+C. `NEXUS_GATEWAY_PORT` overrides the port and must be an integer from 1 to 65535. `NEXUS_GATEWAY_HOST` overrides the host; non-loopback binds force paired-token authentication. Changing the host is not authorization to expose the service.

## Source contract and boundaries

- `GET /health` provides mock health. `GET /api/v1/status` builds status from configured adapters. Other source routes cover pairing, library media and doorbell events and stream controls; consult `src/routes.mjs` for methods and current behavior.
- Pair start, device listing and revocation are loopback-only; claim and pairing status precede bearer enforcement. Protected routes require a paired token when LAN auth is enabled. Event and library stream URLs may accept query tokens; keep them out of logs.
- CORS is configurable; local HTTP alone does not establish secure transport. Review TLS, origins, credential storage, abuse controls and actual TV trust before LAN use. Device integration, direct bridge URLs and cold-start ring behavior need separate proof.
- `GET /api/v1/weather` is protected by the gateway's paired-token policy and accepts an optional validated `town` query for UK Open-Meteo geocoding. Without a town, set `NEXUS_WEATHER_LATITUDE` and `NEXUS_WEATHER_LONGITUDE` to coarse decimal coordinates as the fallback; both are required for that mode. The gateway requests current temperature, WMO weather code and day/night, uses a bounded per-location 15-minute cache, and can serve cached data as `stale: true` for up to 24 hours after a provider failure. No location is bundled in the TV client.
- `GET /api/v1/mission` is protected by the paired-token policy and reports gateway-host CPU, memory and filesystem usage percentages plus measured network throughput in Mbps. CPU and network rates are `null` until a second counter sample is available; network rates remain `null` on unsupported hosts. Windows samples use the fixed `C:\Windows\System32\netstat.exe -e` utility with a timeout and a two-second sampling floor. No active network probe or placeholder value is used.
- Gateway startup may use configured upstreams and media paths. Keep credentials out of source, logs and TV bundles. No hardware configuration, install or deployment is authorized by this document.
