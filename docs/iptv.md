# IPTV channel guide and preview

## Import a local playlist

On the gateway host, use PowerShell 7 and a local playlist export from a provider you are authorised to use:

```powershell
# Metadata-only v1 import (default)
pwsh -NoProfile -File .\scripts\import-iptv.ps1 -Playlist .\local.m3u -Guide .\local.xml.gz

# Opt-in v2 import for manual HLS preview
pwsh -NoProfile -File .\scripts\import-iptv.ps1 -Playlist .\local.m3u -Guide .\local.xml.gz -EnablePlayback
```

The importer accepts `.m3u`/`.m3u8` and optional plain or gzip XMLTV. It atomically replaces the active file at `$HOME/.nexus-tv/iptv.json`; set `NEXUS_IPTV_FILE` and pass the same `-Output` path if the gateway uses another account. Default v1 contains opaque IDs and display metadata only. `-EnablePlayback` writes v2 with eligible provider HLS links in plaintext. Keep that file private, outside source control, and readable only by the gateway account. Use one provider per active import; duplicate exact `tvg-id` entries keep the first. Reimport to refresh listings; omitting `-Guide` replaces listings with a channel-only catalogue.

## Providers, scheduled refresh and logos

**Settings → IPTV providers** (`/settings/iptv`) manages up to 32 providers. Each has a name, an M3U playlist address, an optional XMLTV guide address, a refresh interval from 1 hour to 1 week (default 12 hours), and a playback switch. You can also refresh, enable, disable or delete a provider there.

- **Addresses stay private.** The browser sends each address once. The gateway stores it in `<providerId>.source.json` under `NEXUS_IPTV_DIR` (default `~/.nexus-tv/iptv/`) and never returns it. Treat addresses as secrets, because they can contain credentials. The gateway cannot enforce file permissions on Windows, so keep that directory private to your account.
- **Refresh rules.** Refresh uses the same public-address, port and redirect rules as playback. Limits: 16 MiB playlist, 16 MiB compressed guide, 128 MiB expanded guide, 10,000 channels and 100,000 programmes. A failed refresh keeps the previous listings. The settings page shows a reason, never the address.
- **Scheduled refresh** checks every 10 minutes and refreshes providers whose interval has passed. Set `NEXUS_IPTV_REFRESH=off` to turn it off. Use **Refresh now** for an immediate refresh.
- **Channel IDs.** A provider's channels are named by its provider ID followed by the channel ID. The legacy single file keeps its IDs, so existing favourites still match. A provider channel has a new ID, so favourites for it need re-adding.
- **Turning things off.** Disabling a provider hides its channels. Turning playback off stops HLS links at once, even before the next refresh. Deleting a provider removes its listings and its address.
- **Logos.** When a playlist has a `tvg-logo` address, the gateway fetches the image and serves it at `/api/v1/iptv/logo/<channelId>`. Only PNG, JPEG, WebP or GIF up to 512 KiB are accepted, and the content is checked against its file signature. Images are cached for six hours. The browser never contacts the provider's logo host.

`GET /api/v1/iptv/schedule/{channelId}` (programme details) follows the guide's own rule, like `GET /api/v1/iptv`: a paired token when LAN auth is on and no extra header. The provider and logo routes below are stricter.

Routes, all under the access rule below: `GET` and `POST /api/v1/iptv/providers`; `POST /api/v1/iptv/providers/{id}` to update; `DELETE /api/v1/iptv/providers/{id}`; `POST /api/v1/iptv/providers/{id}/refresh`; and `GET /api/v1/iptv/logo/{channelId}`.  With LAN auth on, a paired token is required. Otherwise the request must come from loopback with `X-Nexus-Playback: 1`. That header also blocks simple cross-site requests. Provider responses never contain an address.

Environment variables: `NEXUS_IPTV_DIR` (provider folder), `NEXUS_IPTV_FILE` (legacy single file), and `NEXUS_IPTV_REFRESH=off`.

A playlist with no channels that contains HLS tags is refused as an HLS-only playlist. DRM, SAMPLE-AES and provider-specific headers remain unsupported.

## Guide matching and programme details

Listings are matched to channels in this order: exact `tvg-id`, the same ID ignoring case, the ID without its iptv-org `@feed` suffix, then the channel name against the guide's display names. A fallback is used only if it finds exactly one guide channel, and a name match never crosses countries. Channels matched by feed or name show "≈ <guide channel> listings", because their times may follow another feed, such as a national East-coast schedule for a local affiliate.

Select a channel's **Now** cell to open its programme details. You see the current programme and the next 24 hours, with sub-title, episode, categories and description. **Back** returns to the guide. The guide keeps only programmes for channels in your playlist, so a large XMLTV file no longer fails a small playlist.

The legacy single file does not refresh itself, and a typical XMLTV covers only 2–3 days. To keep listings current, add the same playlist and guide as a provider with a refresh interval, or reimport regularly. Coverage still depends on the guide containing your channels. [ADR 0011](adr/0011-iptv-custom-guide.md) proposes building a guide for iptv-org channel IDs.

## Browse and preview

- **Live TV → Channel guide** (`/tv/guide`) displays a compact channel grid, search, categories, device-local favourites, and current/upcoming programmes. **Settings → IPTV providers** (`/settings/iptv`) shows import status and has a reload action.
- **Recently watched.** When a channel's video first plays, the guide remembers it on this TV only (up to eight, newest first; ID, name and time). Home shows them under **Continue on IPTV** and in **Recent activity**. Each opens `/tv/guide?channel=<id>`, which starts that channel once the guide has loaded. A channel that is no longer playable shows a message instead.
- `GET /api/v1/iptv` returns sanitized metadata under gateway authentication. A missing file gives an empty guide; invalid/unreadable data gives `503 iptv_unavailable`.
- Choose **HLS only** to filter by eligible links. This checks the playlist format, not whether each channel is online. Select a channel to start a muted preview. Use **Unmute** for sound and **Fullscreen** to expand the same player. Back from fullscreen returns to preview. Back on a player control closes it. Choose another channel to switch, or **Retry** to reconnect. The searchable category picker shows all 29 imported categories and All in one grid.
- Public IPv4 HTTP(S) sources on default ports are eligible. The relay rewrites HLS links and validates clear MPEG-TS, fragmented MP4 and ADTS segments. hls.js handles standard AES-128 identity HLS with HTTPS key requests. DRM, SAMPLE-AES and custom provider headers are unsupported. Keep the gateway on a trusted network. Pairing authenticates LAN requests but does not encrypt plain HTTP.
- To turn playback off, reimport without `-EnablePlayback`. Reload the guide. Replacing the snapshot invalidates opaque child links and may interrupt playback.

Physical-TV playback of provider channels is not yet verified on the packaged webOS app. Playback remains subject to provider authorization and device compatibility. No physical-TV playback result is claimed.

## Implementation

- [PowerShell importer](../scripts/import-iptv.ps1)
- [Gateway reader](../apps/gateway/src/iptv.mjs) · [Provider store](../apps/gateway/src/iptv-store.mjs) · [Refresh](../apps/gateway/src/iptv-refresh.mjs) · [Source parser](../apps/gateway/src/iptv-source.mjs) · [Logo proxy](../apps/gateway/src/iptv-logo.mjs) · [HLS relay](../apps/gateway/src/iptv-relay.mjs) · [Gateway routes](../apps/gateway/src/routes.mjs)
- [Provider design](adr/0009-iptv-providers-refresh-logos.md) · [Guide matching](adr/0010-iptv-guide-matching-and-details.md) · [Custom guide plan](adr/0011-iptv-custom-guide.md)
- [Channel guide](../apps/dashboard/src/views/IptvView.vue) · [IPTV settings](../apps/dashboard/src/views/IptvSettingsView.vue) · [Providers](../apps/dashboard/src/composables/useIptvProviders.ts) · [Logos](../apps/dashboard/src/composables/useChannelLogos.ts) · [Player](../apps/dashboard/src/components/IptvPlayer.vue)

[Roadmap](../ROADMAP.md) · [Compatibility](../COMPATIBILITY.md)
