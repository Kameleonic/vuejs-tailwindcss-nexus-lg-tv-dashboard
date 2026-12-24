# ADR 0003: Authenticated short-lived doorbell media proxy and persistent TV pairing

**Status:** Accepted for the ECO-30 implementation slice, dated 2026-12-13. Supersedes the
[loopback-only first-slice ADR](gateway-loopback-first-slice.md) for LAN access. The 2026-12-06
`docs/security/phase-2-lan-design.md` stays "proposed" with unchanged gates; this ADR records which
of those gates source now satisfies. This is a design decision only: it does not authorise LAN
exposure, deployment, hardware changes or physical TV work.

## Context

- The TV is a stock webOS TV 24 (Chromium 108) client; the gateway is a Node ESM HTTP service on the
  workstation or the future always-on host. The app must stay independent of privileged features.
- Source already implements configurable host binding with fail-closed LAN PIN pairing (`auth.mjs`),
  revocable device tokens whose SHA-256 hashes persist across gateway restarts, a CORS policy,
  opaque media-library IDs with Range streaming, doorbell start/stop/TTL, and SSE ring/status events.
- A bounded standalone SDK test on the workstation (2026-12-13) proved the C31 pull path: the
  WEB-identity RTC sign shard (upstream `mega-yfue/eufy-sdk#422`), a `2048x1536 H.264` first keyframe,
  fragmented MP4 through local FFmpeg, a decoded frame with muted autoplay, and a clean Ctrl+C stop.
  That is workstation/device evidence for the test path, not TV or deployment evidence.
- Gap: doorbell sessions currently return the go2rtc loopback URL in `session.streamUrl`, and the same
  object is broadcast by `stream_live` SSE and by the `status` event's `getStatus()`. The TV cannot
  reach a workstation loopback address and these surfaces disclose bridge topology. ECO-30 and
  ADR-004 (shared ecosystem decisions) require a short-lived authenticated Nexus proxy instead.
- Owner requirement: the TV must not need to log in or re-pair with a PIN on every doorbell stream.

## Decision

1. **Persistent pairing, one time.** The TV pairs once with a 6-digit PIN (`/api/v1/pair/start` then
   `/api/v1/pair/claim`). The device token persists in TV `localStorage`; only its SHA-256 hash persists
   on the gateway (`NEXUS_AUTH_STORE_PATH`). Starting a stream never initiates pairing. Network errors
   and 5xx set `offline` and auto-reconnect; 401 sets `revoked` and requires a fresh PIN. The client
   must classify 401 uniformly on status, stream start, stop and SSE — the current source only does so
   on the status poll, so that is part of this implementation slice, not an existing guarantee.
   Stream **sessions** are short-lived; the pairing credential is not (revocation ends it).
2. **Server-side bridge session, opaque client path.** `createDoorbellController` keeps the private
   upstream URL in memory only. `session.streamUrl` becomes a gateway-relative opaque path
   `/api/v1/doorbell/feed/<sessionId>`; `formatSession()` and SSE expose public fields only. Bridge
   URLs never enter the TV bundle, responses, events, logs or shared evidence.
3. **Authenticated proxy.** The feed route requires the existing paired device token. A `<video src>`
   cannot set an Authorization header, so a query token is permitted on this route (as already done
   for SSE and library streams). Query strings must be redacted from logs and shared evidence;
   responses carry `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. Only
   private/loopback upstreams validated by `parsePrivateUpstreamUrl` are contacted; there is no
   arbitrary destination, path or command API. **The URL credential is the non-expiring pairing
   token**; short-livedness comes from the opaque `sessionId`, the TTL and aborting in-flight fetches.
   The exposure window of that token is bounded only by operator revocation, which is why it must
   never be logged, cached or placed in source or the IPK.
4. **Short-lived and bounded.** The session TTL (`NEXUS_DOORBELL_MAX_STREAM_SECONDS`, default 120 s)
   ends the session and aborts in-flight proxy fetches. A client disconnect aborts that upstream fetch
   without ending the session; explicit Stop and TTL do end it. Back/Esc and navigation stop via
   `/api/v1/doorbell/stream/stop` resolved through `apiUrl()` with the stored Bearer header. App exit
   is best-effort: a `fetch` with `keepalive: true` and the Bearer header (a `sendBeacon` cannot set
   Authorization), with the gateway TTL as the backstop. Stop-on-app-exit remains unproven until the
   physical TV test. No new PIN is used for any stop path.
5. **Transport and LAN gates remain.** The gateway is plain `http.createServer` — source provides no
   TLS — so a non-loopback bind must go through the shared ADR-003 private HTTPS/VPN-with-MFA path
   before any exposure. A non-loopback bind forces `lanAuthRequired` (fail-closed). CORS currently
   allows loopback origins by default and an opt-in opaque/`file://` origin; **CORS is not
   authentication**. Allowed origins, TLS/trust, firewall/VPN/MFA (ECO-20), abuse limits,
   certificate handling and physical TV codec/decode validation stay separate evidence gates. This
   ADR does not approve LAN exposure or delivery.
6. **Stop authentication (decided 2026-12-13).** `/api/v1/doorbell/stream/stop` is token-gated only when
   `lanAuthRequired` is true. `isLanAuthRequired()` leaves it false only on a loopback bind with
   `NEXUS_LAN_AUTH_REQUIRED` unset or false. On that bind the route is reachable only from the local
   machine. Any non-loopback bind forces `lanAuthRequired`, and the shared auth check in `routes.mjs`
   runs before the stop handler, so a LAN client without a valid paired token gets 401. The client
   still sends the stored Bearer header on every stop path. No code change; the decision is recorded so
   the stop surface is not reopened silently.

### Client and feed contract

- `streamUrl` is gateway-relative; the TV resolves it with `apiUrl()` then `withAuthToken()` before
  assigning `<video src>`. It is never used raw against the packaged `file://` origin.
- Stable session fields: `sessionId`, `state`, `streamUrl`, `protocol`, `startedAt`, `expiresAt`,
  `remainingSeconds`. The live feed uses `protocol: 'mse-mp4'`; the client's real-video check must
  accept that protocol and the opaque feed path.
- Feed failures: 401 `unauthorized` (missing/revoked token), 404 `not_found` (unknown or expired
  session), 502 `upstream_unreachable` (private bridge unavailable), 503 `no_live_feed` (mock mode or
  no upstream). Unlike library media, the live feed is chunked fragmented MP4: no Range/206, no
  `Content-Length`, and `Accept-Ranges` is not advertised.

### Amendment, 2026-12-24 (audit fixes)

- **A feed that fails ends the session.** The gateway stops the session and sends `stream_stopped`
  with a reason: `feed_ended`, `feed_stalled` (15 s without data), `feed_no_video` (65 s without a
  first byte) or `feed_unreachable`. A viewer leaving still does not end it (decision 4), a slow
  viewer is not a stall, and one failed viewer does not end a session while another
  has the feed open. A screen that cannot show the picture asks with `stream/stop?failedViewer=<id>&session=<sessionId>`,
  which ends that session (`viewer_failed`) only if it is still running and no other screen has it open. The time limits are judgement values, not C31 measurements.
- **The TV shows LIVE only while its picture moves**, and shows the reason with a way to try again.
- **`mode` can be `unset` or `invalid`.** Mock mode must be chosen. Starting then returns 503
  `doorbell_not_configured` or `doorbell_mode_invalid`.
- **Revoking a device closes its open streams.** If the change cannot be saved, the route returns
  500 `revocation_not_saved`; access still ends at once, and repeating the request retries the save.
- **`eufy` mode keeps one idle connection** to the local Eufy service so rings arrive. It never
  starts a livestream. Its battery cost has not been measured. `ringAlerts` in the status says
  whether rings arrive (`ready`, `connecting`, `not_receiving`, `not_signed_in`, `device_missing`, or
  `null` where the mode reports none), judged from the service's own answer and not from an open
  connection. A fault is shown after 30 s. `configured` is `false` when the mode lacks a setting.
- **Pairing management refuses requests from web pages** (any `Origin`), and every route refuses a
  public host name that is not in `NEXUS_ALLOWED_HOSTS`, which blocks DNS rebinding.

## Consequences

- The TV can start a stream without re-pairing; a PC sleep/power cycle preserves pairing and reconnects.
- A revoked token stops working at the gateway; revocation stays a loopback-only operator action.
- Query tokens appear in media/SSE URLs, so log redaction and `no-store` are mandatory. No credential
  is written into source, the IPK or the TV bundle.
- The gateway is the only hop that knows bridge topology; go2rtc/eufy bridges stay loopback-bound.
- TV reachability and webOS decoding of this 2048x1536 H.264 fMP4 profile remain unverified.

## Alternatives considered

- **Direct go2rtc URL to the TV:** rejected — exposes the loopback bridge, has no per-device auth, and
  is unreachable from the TV.
- **Re-pair per stream:** rejected — violates the owner requirement, poor ten-foot UX, more PIN exposure.
- **Short-lived per-session feed token separate from pairing:** rejected for this slice — it duplicates
  identity and revocation state and adds a second token lifecycle. The opaque sessionId plus TTL
  bounds the session; the pairing token stays the single revocable identity. Reconsider only if a
  device test shows the pairing token in URL query strings is unacceptable.
- **TLS-terminating media service on the TV:** rejected — privileged and outside the stock app path.

## Verification gates

Gateway and dashboard tests must cover proxy auth, opaque URL, TTL/stop, no bridge-URL disclosure and
token reuse. Before any LAN exposure: ECO-20 boundary review, a TV reachability/webOS decode
validation runbook to be authored in the validation-readiness phase, redacted physical-device
evidence, and human approval bound to the exact commit and evidence.
