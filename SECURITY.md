# Security baseline

Nexus TV handles LAN services, provider credentials, user-supplied playlists/URLs, storage paths, and optional privileged operations. Treat the TV as a constrained client, not a trusted security boundary.

## Baseline requirements

- Keep the gateway on the home LAN; do not expose administration, Transmission RPC, NAS, or tuner services directly to the internet.
- Authenticate gateway requests, authorize every operation, rate-limit sensitive actions, and use TLS where the local deployment supports it.
- Keep provider, Home Assistant, NAS, and Transmission credentials on the gateway. Never bundle secrets in the IPK or browser storage.
- Validate playlist/XMLTV data, redirect chains, host/IP destinations, file paths, upload sizes, and MIME/content types. Prevent SSRF, path traversal, command injection, and unsafe redirects.
- Restrict download and recording roots to configured directories; use generated IDs rather than externally supplied paths.
- Separate read-only diagnostics from state-changing commands. Require explicit opt-in for privileged operations and record auditable before/after results.
- Make system changes reversible, firmware-scoped, backed up, and dependency-reviewed. Never permanently delete system files.
- Pin and review dependencies, licenses, update sources, and generated artifacts before release.
- Keep DevSwarm optional; a failed or absent agent service must not prevent media/dashboard functions.

## Privileged operation boundary

Phase 0 proposes no privileged operations. Rooting, service disablement, firewall changes, firmware actions, and native tuner access are outside the stock product path. Any future proposal must include exact firmware scope, source evidence, threat/side-effect analysis, backup and rollback steps, verification criteria, and an explicit user opt-in before execution.

See [risk register](docs/security/risk-register.md) and [architecture proposal](docs/architecture/proposal.md).

