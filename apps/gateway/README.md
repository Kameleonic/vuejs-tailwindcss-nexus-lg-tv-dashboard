# Nexus gateway — first slice

**Status: implemented and checked locally.** The two endpoints, 404 and 405 responses, loopback binding and invalid port handling were checked using an ephemeral local server. See [PROGRESS.md](../../PROGRESS.md) for the evidence record.

A small Node HTTP service on the workstation that exposes **mock** status only. It binds to `127.0.0.1`, so the TV and other LAN devices cannot reach it. The architecture decision is recorded in [the loopback first-slice ADR](../../docs/adr/gateway-loopback-first-slice.md).

## What it does and does not do

- Serves two read-only JSON routes with sample data.
- Makes no external requests, contacts no TV, NAS, or other device, and performs no capability discovery.
- Accepts and returns no credentials, filesystem paths, user-defined URLs, or device identifiers.
- Sends no CORS headers.
- Has no dependencies beyond Node's built-in modules.

## Start

From the repository root in PowerShell:

```powershell
npm run gateway:start
```

The default address is `http://127.0.0.1:8787`. To use another port, set `NEXUS_GATEWAY_PORT` in the same shell first:

```powershell
$env:NEXUS_GATEWAY_PORT = "8790"
npm run gateway:start
```

Stop it with `Ctrl+C`. Clear the override with `Remove-Item Env:NEXUS_GATEWAY_PORT`.

Startup failures print a message to stderr and exit with code `1`:

- **Invalid port:** `NEXUS_GATEWAY_PORT` must be a whole number from 1 to 65535 with no sign, spaces, or leading zeros. An empty value is invalid.
- **Bind failure:** for example, the port is already in use (`EADDRINUSE`) or access is denied (`EACCES`).

No Node.js minimum version has been tested for this slice. The workstation has Node v26.14.0 recorded in [PROGRESS.md](../../PROGRESS.md).

## API

All responses are JSON with `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`. Only `GET` is supported.

| Method and path | Status | Body |
| --- | --- | --- |
| `GET /health` | 200 | `{ "status": "ok", "service": "nexus-gateway", "mode": "mock" }` |
| `GET /api/v1/status` | 200 | `{ "mode": "mock", "services": [{ "id": "nas", "name": "Network storage", "state": "unknown" }, { "id": "home-assistant", "name": "Home Assistant", "state": "unknown" }] }` |

`unknown` means no capability discovery has been performed. It does not mean the service is down.

Errors use this envelope, with a fixed message and no stack trace:

```json
{ "error": { "code": "not_found", "message": "The requested route does not exist." } }
```

| Status | Code | When |
| --- | --- | --- |
| 400 | `bad_request` | The request target cannot be parsed. |
| 404 | `not_found` | The path is not one of the two routes. This applies to every method. |
| 405 | `method_not_allowed` | A known route receives a method other than `GET`. The response includes `Allow: GET`. `HEAD` is rejected in the same way. |
| 500 | `internal_error` | An unexpected failure. The details go to the server console only. |

Query strings are ignored. Trailing slashes do not match (`/health/` returns 404).

### Examples

Use `curl.exe` in PowerShell. Plain `curl` is an alias for `Invoke-WebRequest` there.

```powershell
curl.exe -i http://127.0.0.1:8787/health
curl.exe -i http://127.0.0.1:8787/api/v1/status
curl.exe -i -X POST http://127.0.0.1:8787/health
```

The last command should return 405 with `Allow: GET`.

## Files

- `src/main.mjs`: entry point; reads the port, starts the server, and reports startup errors.
- `src/config.mjs`: loopback host, default port, and strict `NEXUS_GATEWAY_PORT` parsing.
- `src/server.mjs`: server creation and loopback-only listen.
- `src/routes.mjs`: exact-match routes, method checks, and error responses.
- `src/http-response.mjs`: shared JSON and error response helpers.
- `src/mock-status.mjs`: the sample data for both routes.

## Limitations

- **Unauthenticated.** Any process or user on this workstation can read the responses. This is acceptable only because the slice is mock-only and loopback-bound.
- **Not reachable from the TV.** A TV on the LAN cannot call `127.0.0.1` on the workstation.
- **No CORS.** A browser page served from another origin, including the Vite dev server, cannot read these responses. The dashboard does not use this gateway yet.
- **No HTTPS, rate limiting, or request-size policy** beyond Node's defaults.
- **Mock data only.** No real adapter exists. Services are not discovered.

## Gates before LAN access or real adapters

Do not bind to the LAN or connect a real adapter until each of these has a documented design and evidence:

1. **Credential provisioning.** Credentials live on the gateway host and never in source, the TV bundle, or the repository.
2. **Authenticated requests** for every route, with the failure behaviour defined.
3. **TLS and trust** for LAN traffic, including certificate handling.
4. **Allowed origins**, including the webOS app origin, and an explicit CORS policy.
5. **Replay and abuse controls**: request limits, rate limits, and a size policy.
6. **Device review.** Confirm the TV software version and webOS TV version, and review the NAS firmware and measured capacity before deploying anything to those devices.
7. **Adapter permissions and failure behaviour** for each real adapter, such as NAS, Home Assistant, or Transmission.
8. **A new ADR** that supersedes the loopback-only decision before any LAN binding.
