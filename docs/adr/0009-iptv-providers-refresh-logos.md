# 0009 · IPTV providers, scheduled refresh and logos

Status: proposed on 2026-12-14 and implemented in the Nexus checkout (uncommitted). Not independently reviewed. Physical webOS validation is pending.

Context: [ADR 0007](0007-iptv-guide.md) kept the guide to a single operator-run import with no network feed. [ADR 0008](0008-iptv-playback.md) added opt-in HLS playback through a pinned, validated relay. Phase 3 still lacked multiple providers, provider editing, scheduled refresh and channel logos.

## Decisions

1. **Provider store.** The gateway keeps one snapshot per provider in a private directory, `NEXUS_IPTV_DIR` (default `~/.nexus-tv/iptv/`). An index file `providers.json` records each provider's ID, name, enabled flag, playback flag, refresh interval and last refresh outcome. The legacy single file (`NEXUS_IPTV_FILE`, default `~/.nexus-tv/iptv.json`) still loads as an unprefixed legacy source, so existing devices keep their favourites.
2. **Namespaced channel IDs.** A provider channel's ID is the 8-hex provider ID followed by the 24-hex channel ID, giving a 32-hex ID. It fits the existing opaque-ID pattern, so the media routes and dashboard validation do not change. Legacy channel IDs are unchanged.
3. **Source addresses stay private.** A provider's playlist and guide addresses are stored in `<providerId>.source.json`. They are written by the authenticated API and never returned: read endpoints report only `sourceConfigured` and `guideConfigured`. On Windows, file permissions are not enforced, so the directory must stay private.
4. **Scheduled refresh.** This supersedes the "no network feed" part of ADR 0007 for configured providers only. The gateway fetches a configured source under the same public-IPv4, port and redirect policy as the relay. Limits: 16 MiB playlist, 16 MiB compressed XMLTV, 128 MiB expanded XMLTV, 10,000 channels, 100,000 programmes. Intervals run from 1 to 168 hours and default to 12. The scheduler checks every 10 minutes and can be turned off with `NEXUS_IPTV_REFRESH=off`. Replacement is atomic: a failed refresh keeps the previous snapshot and stores only an error code. A playlist with no channels that carries HLS tags is refused as HLS-only. Playlist parsing follows the PowerShell importer's rules, so a manual import and a refresh give the same channels.
5. **Provider editing.** Authenticated routes create, update, enable, disable, refresh and delete providers. Deleting removes the snapshot and the source file. Disabled providers are hidden from the guide and cannot be played. Turning playback off stops HLS links at read time, before the next refresh.
6. **Logos.** `/api/v1/iptv/logo/<channelId>` fetches the playlist's `tvg-logo` address under the same public-IP policy, with a 512 KiB limit and a 10-second timeout. It accepts only PNG, JPEG, WebP and GIF, identified by file signature rather than the provider's content type. Results are cached in memory for six hours. **Revised from the first draft:** the dashboard fetches logos with its normal auth headers and displays object URLs. No token is put in an image address, so the query-token exception to the auth gate is not needed.
7. **Access.** Provider routes and the logo route use the same gate as the playback route: a paired token when LAN auth is on, otherwise loopback plus `X-Nexus-Playback: 1`. Updates use `POST` on `/providers/{id}` and deletes use `DELETE`, so the CORS method list is unchanged.
8. **Still unsupported.** DRM, SAMPLE-AES, custom provider headers and provider sign-in remain out of scope. Refresh and logo fetches make outbound requests to provider hosts. The operator guide tells the operator this.

## Consequences

- Operators must treat source addresses as secrets, because they can contain credentials.
- Scheduled refresh makes the gateway a periodic client of provider hosts. Operators should confirm they are authorised to use each source.
- A provider's channels get new IDs, so favourites for them must be re-added on each device.
- The legacy single file and the importer still work unchanged, which keeps a no-network path available.

## Verification

Run on 2026-12-14 against the working tree, not committed:

- Gateway: 116/116 tests pass. Suites cover the provider store, the merged guide, refresh and parsing, and the provider and logo routes.
- Mutation checks, each restored afterwards: logo signature check removed (1 failure), local UI gate bypassed (2 failures), playback eligibility widened (1 failure), playback-off filter removed (1 failure).
- Dashboard: 39/39 tests pass. `vue-tsc --noEmit` is clean and `vite build` succeeds.

No TV or webOS run is claimed. Device checks remain open: provider playback, logo display, and the settings page on the packaged app.

See the [operator guide](../iptv.md) and [ADR 0007](0007-iptv-guide.md), [ADR 0008](0008-iptv-playback.md).
