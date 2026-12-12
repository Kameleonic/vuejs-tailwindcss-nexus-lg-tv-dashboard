# Eufy C31 (T8223) Local Doorbell Bridge (D3)

This optional Docker Compose stack runs `eufy-security-ws` and `go2rtc` bound strictly to `127.0.0.1` on the workstation host so the Nexus gateway can wake the doorbell on demand, stream over HTTP MP4/MSE, and forward ring alerts via SSE without exposing any credentials to the TV client.

## Security & Account Hygiene

1. **Use a dedicated shared Eufy account** (invited from your primary Eufy Security app with access to the C31 doorbell only). Eufy invalidates sessions when two clients share one login.
2. **Never commit `.env`** or paste credentials into `apps/dashboard/` or git history.
3. Both containers bind only to `127.0.0.1` (`3000` for `eufy-security-ws`, `1984` for `go2rtc`). The Nexus gateway validates `NEXUS_EUFY_WS_URL` and `NEXUS_GO2RTC_URL` against a strict loopback/RFC1918 allowlist.

## Quick Start

```powershell
Copy-Item .env.example .env
# Fill in EUFY_SHARED_EMAIL and EUFY_SHARED_PASSWORD in .env
docker compose up -d
```

Then start the Nexus gateway with live doorbell mode:

```powershell
$env:NEXUS_DOORBELL_MODE = "eufy"
$env:NEXUS_EUFY_WS_URL = "ws://127.0.0.1:3000"
$env:NEXUS_EUFY_DEVICE_SERIAL = "<your-C31-serial>"
$env:NEXUS_GO2RTC_URL = "http://127.0.0.1:1984"
$env:NEXUS_GO2RTC_STREAM = "doorbell_c31"
npm run gateway:start
```

Live sessions are bounded by `NEXUS_DOORBELL_MAX_STREAM_SECONDS` (default `120`s) and automatically send `device.stop_livestream` on Stop, Back/Esc, navigation away, or TTL expiry to preserve battery life.
