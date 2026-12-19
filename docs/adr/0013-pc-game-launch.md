# 0013 · Launch PC games from Nexus through Moonlight TV

Implemented in source on 2026-12-18. Not yet independently reviewed at delivery level. No physical TV, Sunshine host or controller test has been run. Shared manifest: GS-0 to GS-3, ECO-55, NEX-004.

## Context

The household wants to pick a game on the TV, have it start on the PC and see the stream as natively as possible. The Gaming screen ([ADR 0006](0006-pc-preferences.md)) could only open Moonlight or switch HDMI input.

GS-0 feasibility findings, read from source on 2026-12-18 (redacted, no device used):

- **Moonlight TV accepts launch parameters.** `mariotaku/moonlight-tv` at `41753db` (2026-12-16), `src/app/platform/webos/app_webos.c` `app_handle_launch` parses the webOS launch JSON for `host_uuid` (string) and `host_app_id` (number or numeric string). `launcher.controller.c` `select_pc` selects that host and `apps.controller.c` calls `launcher_launch_game` once the host's app list contains that ID. The webOS app ID is `com.limelight.webos` (`CMakeLists.txt`). It is a native app using the TV's media pipeline, not a browser page.
- **Sunshine exposes host identity without credentials.** `LizardByte/Sunshine` at `30662b3` (2026-12-17), `src/nvhttp.cpp` `serverinfo` over plain HTTP (GameStream port, default 47989) returns `uniqueid`, `state` (`SUNSHINE_SERVER_BUSY`/`SUNSHINE_SERVER_FREE`) and `currentgame`. These three are written for HTTP and HTTPS alike; only the MAC address (placeholder) and `PairStatus` differ over HTTP. Behaviour of the installed Sunshine release still needs a device check.
- **Sunshine app IDs are deterministic.** `src/process.cpp` `calculate_app_id`: CRC-32 of the app name, plus the SHA-256 hex of the image file when a valid PNG `image-path` is set, read as signed 32-bit, absolute value; on collision an index is appended. A name hashing to `INT32_MIN` has no usable ID and the catalogue rejects it.
- **The Sunshine app list needs privileges Nexus should not hold.** `/api/apps` (`confighttp.cpp`) requires the admin Basic credential and returns every app's command lines. `/applist` requires a paired client certificate.
- **Workstation state (read-only, 2026-12-18):** RTX 2080 SUPER (NVENC), Windows 11 Pro, Steam installed, no Sunshine installed, only Wi-Fi connected (MediaTek MT7925). The TV software reports webOS TV 24 per [compatibility](../../COMPATIBILITY.md); the shared inventory still says LG C2. Moonlight TV's support for this firmware is not checked.

## Decision

1. **Transport:** Sunshine on the PC, Moonlight TV (native webOS client) on the TV. No in-browser decoding. HDMI and the plain "Launch Moonlight" button stay as fallbacks.
2. **Catalogue:** an operator-owned JSON file on the gateway (`NEXUS_GAMING_CATALOG_FILE`) lists each game's Nexus ID, title, optional platform and art, and either `sunshineAppName` (ID computed as Sunshine does for apps without a custom image) or an explicit `sunshineAppId`. The gateway never reads Sunshine's app list and holds no Sunshine credential or client certificate.
3. **Launch broker:** the TV asks the gateway to launch a catalogue ID. The gateway checks `serverinfo` and returns Moonlight's launch parameters. The dashboard re-validates them and calls the webOS Application Manager. Moonlight then authenticates with its own pairing and asks Sunshine to start the allow-listed app.
4. **One session at a time:** if a different app is running the gateway answers 409 with the running game when it is in the catalogue. The TV offers to resume it. Nexus cannot quit games; the user quits in Moonlight.
5. **Optional wake:** if `NEXUS_GAMING_WOL_MAC` is set, an offline host triggers one magic packet per 30 s (a failed send does not start the cooldown) to a limited or private broadcast address, and the TV retries for up to 120 s. It only follows a user's choice of game.

## Contract (Nexus gateway → paired TV)

All responses are `no-store` JSON except a successful art response; art 404s are JSON errors. Under LAN auth every route needs the paired Bearer token. No query token is accepted on gaming routes.

| Route | Behaviour |
| --- | --- |
| `GET /api/v1/gaming/catalog` | `{ games: [{ id, title, platform, hasArt }], catalog: 'ok' \| 'invalid' \| 'unconfigured', host: { state: 'free' \| 'busy' \| 'offline' \| 'unconfigured', currentGame: { id, title } \| null }, canWake, updatedAt }`. A running app outside the catalogue is `{ id: null, title: null }`. |
| `GET /api/v1/gaming/art/<id>` | The game's PNG/JPEG/WebP art (≤ 2 MB) from the catalogue folder, `private, max-age=300`, `nosniff`; 404 otherwise. |
| `POST /api/v1/gaming/launch` `{ gameId }` | Requires the paired token, or loopback plus `X-Nexus-Playback: 1` when LAN auth is off (CSRF gate). 200 `{ status: 'ready', resuming, launch: { appId: 'com.limelight.webos', params: { host_uuid, host_app_id } } }`; 202 `{ status: 'waking', retryAfterSeconds }`; 400 `bad_game`; 404 `not_found`; 409 `host_busy` with `currentGame`; 503 `gaming_unconfigured`, `host_offline` or `wake_failed`. |

Configuration:

| Variable | Meaning |
| --- | --- |
| `NEXUS_GAMING_HOST_URL` | `http://<private PC address>:47989`. Plain HTTP and RFC 1918/loopback only; anything else disables gaming. Without a port, 47989 is used. |
| `NEXUS_GAMING_CATALOG_FILE` | Path to the catalogue JSON; art files sit beside it. See `deploy/gaming/games.example.json`. Re-read when its modification time changes. |
| `NEXUS_GAMING_WOL_MAC` / `NEXUS_GAMING_WOL_BROADCAST` | Optional wake target and broadcast address (default `255.255.255.255`; must be limited or private, not loopback). |

## Security

- The TV sends only a catalogue ID matching `^[a-z0-9][a-z0-9-]{0,47}$`. No path, command, app name or host reaches the gateway or the PC from the TV.
- The gateway only fetches `serverinfo` from the configured private host, with a 1.5 s timeout, redirects refused and a 16 KB reply cap. It parses four fields (`status_code`, `uniqueid`, `state`, `currentgame`) with bounded patterns and fails closed to `offline`.
- Catalogue validation rejects duplicate IDs, duplicate Sunshine apps, control characters, out-of-range IDs and art outside the catalogue folder. Rejection reasons go to the gateway log only.
- The hostname, MAC and Sunshine app names are never returned to the TV.
- Moonlight's own pairing protects Sunshine. A paired Moonlight client can launch any app in Sunshine's list, so the Sunshine list itself must stay an allow-list of games. The Sunshine admin UI stays on the PC (`origin_web_ui_allowed` = `pc`) and nothing is port-forwarded.

## Consequences and open gates

- `sunshineAppName` only matches apps without a custom PNG image in Sunshine. Apps with one need an explicit `sunshineAppId`, which the operator reads from Sunshine. A wrong ID makes Moonlight open on the host's game list instead of starting the game.
- Moonlight must already have this PC paired; otherwise it opens on its own host screen.
- The gateway needs Node.js 22.2 or later (`node:zlib` `crc32`); `apps/gateway/package.json` declares it.
- Wake-on-LAN over the PC's current Wi-Fi link is unreliable; a wired link is required before ECO-55 latency evidence (GS-5).
- Still unverified: Moonlight TV install and launch on this TV and firmware (Developer Mode), the launch-parameter path on a device, relaunch when Moonlight is already open, controller input, 1080p60 latency, audio sync, and wake timing. Simulator and browser results do not count as device evidence.

Setup: [GS-4 runbook](../gaming-setup.md). `scripts/gaming-catalog-from-sunshine.mjs` builds the catalogue from Sunshine's `apps.json` with Sunshine's exact ID rules (name, PNG image hash, position on collision), so explicit IDs need no manual lookup.

Rollback: remove `gaming.mjs`, its routes and server wiring, `GameLibrary.vue`, `useGamingLibrary.ts` and `data/gaming.ts`; the ADR 0006 manual launch buttons are unchanged.
