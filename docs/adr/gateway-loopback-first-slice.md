# ADR: Loopback-only, mock-mode gateway for the first Phase 2 slice

**Status:** Accepted for the first slice only, dated 2026-12-06. Local endpoint, invalid port and port-conflict checks have passed. This decision does not authorise LAN binding, real adapters, or device contact.

## Context

The gateway is the planned boundary for provider, storage, and device adapters, and the TV app is meant to reach it later through an authenticated API. Authentication, credential provisioning, TLS, origin policy, pairing, and replay controls are not yet designed. A gateway on the LAN before those exist would expose unauthenticated routes to every device on the network. The TV and NAS firmware are also unconfirmed, so no device-specific behaviour can be assumed.

## Decision

For the first slice:

- Bind only to `127.0.0.1`. The host is not configurable.
- Serve mock status only. The `unknown` state means no capability discovery has been performed.
- Accept only exact-match `GET` routes. Send no CORS headers.
- Read the port from `NEXUS_GATEWAY_PORT` (default 8787), parsed strictly. Bind failures exit with a nonzero status.
- Use Node's built-in modules only, with no dependencies and no build step.

## Consequences

- A TV on the LAN cannot reach the gateway. The app cannot use it on the device yet.
- The dashboard cannot read the gateway from another origin, because no CORS policy exists.
- Any local process on the workstation can read the mock responses. That is acceptable only while the data is sample data.
- Moving to LAN access requires a new ADR that supersedes this one. It must cover the gates in [the gateway README](../../apps/gateway/README.md#gates-before-lan-access-or-real-adapters).

## Alternatives considered

- **Web framework such as Express or Fastify:** rejected for this slice because it adds dependencies the first slice does not need.
- **LAN binding with a shared token:** deferred. Token storage, rotation, transport security, and origin handling would have to be designed first.
- **TypeScript with a build or runtime step:** deferred. Plain ES modules keep the slice small and avoid a toolchain decision the dashboard already makes separately.
