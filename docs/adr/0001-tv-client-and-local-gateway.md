# ADR-0001: TV client and separate local gateway

- **Status:** Proposed for review
- **Date:** 2026-12-05

## Context

The LG TV is a constrained webOS app environment. Filesystem protocols, indexing, Transmission, recording jobs, Home Assistant integration, and service credentials are better handled outside the TV. The DNS-320L's exact Alt-F build and service capacity are unknown.

## Proposal

Keep the webOS application as a user interface/playback client. Place authenticated integrations and filesystem access behind a local gateway on a separately verified host. Use the DNS-320L initially as a network storage target.

## Consequences

- The UI can run on stock webOS without root and the gateway can evolve independently.
- The gateway is a security boundary and requires authentication, URL/path validation, and LAN-only exposure.
- Workstation availability or a future dedicated host is required for backend jobs.
- NAS services remain deferred until read-only inventory and benchmarks establish suitability.

## Alternatives considered

- TV-only services: rejected as a baseline because direct filesystem and service-runtime capabilities are not established and Developer Mode is temporary.
- All services on DNS-320L: deferred because of legacy hardware and unverified installed firmware/package ABI.

