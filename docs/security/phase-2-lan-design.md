# Gateway LAN access: design and open decisions

Status: proposed, 2026-12-06; source status note 2026-12-13. Source now supports a configurable
host with fail-closed paired-token authentication, a CORS policy, revocable persisted device-token
hashes, read-only adapters, an opaque media library and doorbell session controls. The
loopback-only first-slice ADR is superseded for LAN access by
[ADR 0003](../adr/0003-authenticated-doorbell-media-proxy.md). The requirements below remain design
gates, not evidence of deployed TLS, auth, firewall or TV behaviour.

```mermaid
sequenceDiagram
  participant Owner
  participant TV as Packaged TV app
  participant GW as Gateway on workstation
  Owner->>GW: Initiate short-lived pairing
  Owner->>TV: Enter pairing information
  TV->>GW: Request connection over verified TLS
  GW-->>TV: Scoped client credential after approval
  TV->>GW: Authenticated API request
  GW-->>TV: Authorized response
```

This is a proposed flow, not an implementation or a claim of device compatibility. A pairing protocol must bind approval to the intended gateway identity and client, expire challenges, limit retries, and prevent interception or substitution. Do not transmit a reusable credential until server identity has been verified.

## Security requirements

- Use verified TLS for LAN traffic; never disable certificate validation or silently fall back to HTTP. Establish a certificate and hostname scheme the actual webOS TV 24 (Chromium 108) client trusts before enabling LAN access. TV 22 simulator behavior alone is insufficient evidence.
- Use individually revocable, scoped client credentials. Define issuance, secure storage on the TV, rotation, revocation, and recovery before implementation. Provider and NAS credentials stay on the gateway.
- Authenticate and authorize every real-data endpoint. Pairing and health exposure need explicit threat review; apply bounded payloads, timeouts and rate limits, especially for pairing attempts.
- Reject unapproved origins and handle preflight explicitly. Do not treat CORS as authentication. LG says webOS TV follows CORS; the actual packaged app's origin and request headers need measurement on the target version. A `null` origin is shared by multiple opaque origins and cannot identify our app by itself.
- Bind to an explicitly selected LAN interface only after these gates pass. No automatic internet exposure, UPnP port mapping, or arbitrary destination/path/command API.
- Store no tokens or credentials in logs. Return generic errors and record only the minimum security events needed for troubleshooting.

## Compatibility investigation

1. Confirm TV **Software Version** and **webOS TV Version**. Record the exact simulator build separately.
2. In the simulator, observe the packaged app's `Origin` and preflight behavior with a disposable local endpoint containing no credentials or user data; verify again on the TV when authorized.
3. Evaluate certificate trust and hostname resolution with the actual TV. Compare a certificate from a trusted public CA for an owned hostname against an explicitly trusted private CA only if the TV offers a supported trust mechanism. Neither is assumed to work. Avoid exposing an endpoint publicly just to obtain a certificate; any issuance method requires separate review.
4. Evaluate device credential storage and pairing usability, including the implications of a browser-accessible token and a compromised app or LAN client. Choose an approach only after platform evidence.
5. Write an ADR with chosen options, failure modes, threat model, and revocation procedure before implementing LAN binding.

### Simulator observation — 2026-12-06

In the running webOS TV 22 Simulator 1.4.1, the packaged dashboard loaded from `file:///.../dist/index.html` reported `location.origin` as `file://` in its inspector. A `fetch` with a custom `X-Nexus-Probe` header to a temporary workstation loopback HTTP endpoint succeeded. The endpoint observed one GET with no `Origin` header and no preceding OPTIONS request. The probe used sample data, allowed all origins for the experiment, and was stopped afterwards. This observation is limited to this simulator and invocation; it does not establish actual TV origin, CORS enforcement, TLS behavior, or a safe server policy. Do not infer that a missing Origin identifies the application.

## Sources

- [LG webOS TV CORS FAQ](https://webostv.developer.lge.com/faq/how-to-solve-the-problem-if-cors-occurs)
- [MDN same-origin policy and file origins](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy)
- [MDN Access-Control-Allow-Origin and null origins](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Allow-Origin)
- [LG web app types](https://webostv.developer.lge.com/develop/getting-started/web-app-types)
