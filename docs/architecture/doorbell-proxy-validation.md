# TV doorbell proxy validation runbook (ECO-30)

Status: **prepared, not executed**, 2026-12-13. This is a checklist and evidence template for a
user-operated physical TV test. It is not evidence that any TV, webOS decode, LAN exposure or
deployment was validated. The workstation SDK test that reached a C31 first frame, and the gateway
proxy tests, are separate source/local evidence recorded in the shared handover.

## Gates before starting

- **ECO-20 boundary review is a dependency**: actual router/switch routes, firewall, access matrix,
  VPN/MFA, TLS termination and certificate trust must be reviewed with evidence before the gateway
  binds to anything other than loopback. This runbook does not authorise a non-loopback bind, port
  forwarding, TLS setup, installation or deployment.
- The gateway is plain HTTP (`http.createServer`); source provides no TLS. A non-loopback bind
  must go through the shared ADR-003 private HTTPS/VPN-with-MFA path first.
- Pair the TV once with a 6-digit PIN (`/api/v1/pair/start` on the workstation, then `/pair/claim`
  on the TV). No per-stream login is part of this design; ADR 0003 decision 1.
- Keep credentials, verification codes, device serials, the loopback token and bridge URLs out of
  chat, project files, logs, screenshots and shared evidence. Query strings must be redacted from
  logs; `no-store` is set on media responses.

## Checks (full ECO-30 matrix)

No mode gives both rings and live video yet. Run rows 2, 2a and 4 in `eufy` mode, and rows 3 and 5-10 in
`bridge` mode. A failure of the other half in either mode is expected, not a finding.

| # | Check | Pass condition | Stop condition |
| --- | --- | --- | --- |
| 1 | TV reachability | Packaged app reaches the paired gateway over the approved LAN path; `/health` and `/api/v1/status` answer | Any unapproved exposure or `lanAuthRequired` off on a non-loopback bind |
| 2 | Cold-start ring | With the doorbell idle, a ring event surfaces the banner. In `eufy` mode one listening connection to the local Eufy service is open while idle, and no livestream starts by itself (owner decision, 2026-12-24) | Ring never arrives, more than one connection is open, or the camera wakes without a request |
| 3 | First frame | `Start Live View` yields a decoded/rendered first frame in the TV `<video>`; record the observed codec/resolution | No frame, black video, or an unauthenticated feed URL |
| 2a | Idle battery cost | Battery level recorded before and after a set idle period with the listener open; compare with the same period with the gateway stopped | Unexplained drain. This cost has never been measured |
| 4 | Banner only while app active | Ring banner appears only while the dashboard app is active and clears on dismissal/TTL | Banner appears outside the app or persists |
| 5 | Stop: Back/Esc | Back/Esc (webOS keyCode 461) ends the session, and the bridge's stream is seen to close | Stream continues |
| 5a | OK pressed twice or held | On Stop, Start Live View and the ring banner's Dismiss (rings: `eufy` mode), a quick second press or a 2 s hold does nothing more; a press a second later works | The camera starts again, or the control behind the banner is pressed |
| 6 | Stop: navigation | Leaving the doorbell view ends the session | Stream continues |
| 7 | Stop: app exit | Exiting the app ends the session via the authenticated keepalive stop, or the TTL backstop | Unauthenticated relative beacon, or stream continues past TTL |
| 8 | Stop: expiry/TTL | Session ends at `NEXUS_DOORBELL_MAX_STREAM_SECONDS`; in-flight proxied fetches are aborted | Any lingering `ffmpeg`, upstream fetch or session |
| 9 | webOS decode | webOS TV 24 (Chromium 108) decodes the 2048x1536 H.264 fragmented MP4 profile through the opaque authenticated feed | Decode failure; profile then needs its own review (no assumption of direct play) |
| 10 | Power-cycle / PC wake | After a gateway restart or PC sleep/wake, `Start Live View` works with **no PIN prompt**; the stored token and gateway URL survive | A re-pair is required on a normal restart |
| 11 | Log/response hygiene | No `token=`, bridge URL, serial or credential in console output, responses, SSE events or shared evidence | Any disclosure; stop and redact before continuing |

## Procedure

1. Confirm both Git revisions, working trees, the ECO-20 evidence review and the exact build being
   tested. Do not change host, firewall, certificate or account settings as part of this run.
2. Start the gateway with the reviewed configuration; start the TV app from the packaged build.
3. Pair once if not already paired. Verify `/api/v1/pair/status` reports paired.
4. Walk checks 2–11 above. Use the workstation operator route for pair/claim and revocation only.
5. Stop via Ctrl+C on the gateway and app exit; confirm no `ffmpeg`/Node listener or active session
   remains. Revoke the test device from loopback if the run is complete.

## Redacted evidence template

```text
Date/time and timezone:
Build / commit (exact SHA):
Gateway bind and auth mode (no addresses/tokens):
TV platform (webOS TV version, Chromium baseline):
Check 1-11 results: pass / fail / blocked, one line each
Codec, resolution and protocol observed (no serials):
Stop behaviour and TTL observed:
Reviewer (different owner) verdict:
Blockers, gaps and rollback revision:
Human approval bound to exact commit/evidence: pending
```

Keep simulator and workstation evidence separate from physical-device evidence, and never report an
unperformed check as a result. ECO-30 is complete only when the full matrix has redacted
physical-device evidence and human acceptance of the exact artifact.
