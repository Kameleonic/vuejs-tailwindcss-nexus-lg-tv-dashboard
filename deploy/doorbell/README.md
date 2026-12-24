# Eufy C31 (T8223) Local Doorbell Bridge (D3)

This optional Docker Compose stack runs `eufy-security-ws` and `go2rtc` bound strictly to `127.0.0.1` on the workstation host so the Nexus gateway can forward ring alerts to the TV without exposing any credentials to the TV client.

**No mode gives both ring alerts and live video yet.**

| `NEXUS_DOORBELL_MODE` | Ring alerts | Live video |
| --- | --- | --- |
| `eufy` (this stack) | Yes | No. The gateway cannot start the camera through the real service yet |
| `bridge` (separate C31 bridge) | No | Yes, not yet checked on the TV |
| `mock` | Demo only | Demo only |

Ring alerts appear only while Nexus is open on the TV. They do not appear over Netflix or an HDMI input, and they make no sound. `eufy` mode has not been tested with a real doorbell or Eufy login.

## Security & Account Hygiene

1. **Use a dedicated shared Eufy account** (invited from your primary Eufy Security app with access to the C31 doorbell only). Eufy invalidates sessions when two clients share one login.
2. **Never commit `.env`** or paste credentials into `apps/dashboard/` or git history.
3. Both containers bind only to `127.0.0.1` (`3000` for `eufy-security-ws`, `1984` for `go2rtc`). The native launcher (`start-native.ps1`) uses `go2rtc.native.yaml`, which listens on this PC only; `go2rtc.yaml` is for the container and must not be used natively, because it would open ports to the network. The Nexus gateway validates `NEXUS_EUFY_WS_URL` and `NEXUS_GO2RTC_URL` against a strict loopback/RFC1918 allowlist.

## Quick Start

```powershell
Copy-Item .env.example .env
# Fill in EUFY_SHARED_EMAIL and EUFY_SHARED_PASSWORD in .env
docker compose up -d
```

Then start the Nexus gateway with ring alerts mode:

```powershell
$env:NEXUS_DOORBELL_MODE = "eufy"
$env:NEXUS_EUFY_WS_URL = "ws://127.0.0.1:3000"
$env:NEXUS_EUFY_DEVICE_SERIAL = "<your-C31-serial>"
$env:NEXUS_GO2RTC_URL = "http://127.0.0.1:1984"
$env:NEXUS_GO2RTC_STREAM = "doorbell_c31"
npm run gateway:start
```

`NEXUS_DOORBELL_MODE` must be `eufy`, `bridge` or `mock`. If it is missing, the TV says the doorbell is not set up; if it is mistyped, the TV and the gateway log say the setting is not valid.

In `eufy` mode the gateway keeps one connection to `eufy-security-ws` open while idle, so rings are heard. It does not wake the camera. The effect on the doorbell's battery has not been measured.

If rings stop arriving for more than 30 seconds, Home and Front Door say so. "May need signing in" means the service is running but not signed in to Eufy.

Live sessions are bounded by `NEXUS_DOORBELL_MAX_STREAM_SECONDS` (default `120`s) and end on Stop, Back/Esc, navigation away, or TTL expiry to preserve battery life. In `bridge` mode, the only one with live video today, ending a session closes the bridge's stream. `device.stop_livestream` belongs to `eufy` mode, where live video cannot start yet.
