# Phase 2 gateway: first slice

> Historical design; see [current progress](../../PROGRESS.md) and the shared [ecosystem plan](../../../dev-swarm-os/docs/ecosystem/README.md) for superseding source observations and target topology.

Status: first slice implemented and locally smoke-checked; no gateway service has been deployed to a device.

## Purpose and boundary

Provide a small workstation-hosted HTTP service exposing explicitly labelled mock status. Bind to `127.0.0.1` only for this first slice. A TV on the LAN cannot reach this binding; LAN access requires a separate design for authentication, transport security, origin handling and device pairing.

```mermaid
flowchart LR
  Browser[Workstation client] -->|loopback HTTP| API[Gateway]
  API --> MOCK[Mock status adapter]
  NAS[NAS: capability unknown]
  TV[TV: firmware unknown]
```

## API contract

All responses are JSON with `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`. Only GET is supported. Other methods on known routes return 405 and `Allow: GET`. Unknown routes return 404. Errors use `{ "error": { "code": "...", "message": "..." } }` without stack traces.

| Route | Response |
| --- | --- |
| `/health` | `{ "status": "ok", "service": "nexus-gateway", "mode": "mock" }` |
| `/api/v1/status` | `{ "mode": "mock", "services": [{ "id": "nas", "name": "Network storage", "state": "unknown" }, { "id": "home-assistant", "name": "Home Assistant", "state": "unknown" }] }` |

The status response is sample data: `unknown` expresses that no capability discovery has been performed. No credentials, filesystem paths, user-defined URLs, external requests, or device identifiers are accepted or returned. Do not enable CORS in this slice. Make the port configurable through `NEXUS_GATEWAY_PORT`, defaulting to 8787, and reject values outside 1–65535. Bind failures must result in a clear error and nonzero exit.

## Implementation manifest

1. Create `apps/gateway` with a minimal Node HTTP server using built-in modules. Implement loopback binding, strict port parsing and startup error handling.
2. Implement the two exact read-only routes, method rejection and consistent JSON error responses. Keep each function under 50 lines.
3. Add root workspace and gateway start commands; avoid new dependencies. Keep the existing dashboard and its build scripts working.
4. Document local startup, API examples, limitations and future security gates in the gateway README. Update the progress log and changelog to reflect implemented evidence only.

Executor must not contact devices, install packages, enable LAN binding, run a persistent service, run tests, or edit files outside the project. The orchestrator will review generated changes and perform the appropriate verification after implementation.

## Later gates

Before LAN access, design credential provisioning, authenticated requests, TLS and trust, allowed origins including the webOS app origin, and replay/abuse controls. Review the actual TV and NAS firmware and measure NAS capacity before selecting any deployment to those devices. Connect real adapters only after defining their permissions and failure behavior.
