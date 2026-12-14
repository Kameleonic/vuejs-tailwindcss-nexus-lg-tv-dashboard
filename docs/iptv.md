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

## Browse and preview

- **Live TV → Channel guide** (`/tv/guide`) displays a compact channel grid, search, categories, device-local favourites, and current/upcoming programmes. **Settings → IPTV providers** (`/settings/iptv`) shows import status and has a reload action.
- `GET /api/v1/iptv` returns sanitized metadata under gateway authentication. A missing file gives an empty guide; invalid/unreadable data gives `503 iptv_unavailable`.
- Choose **HLS only** to filter by eligible links. This checks the playlist format, not whether each channel is online. Select a channel to start a muted preview. Use **Unmute** for sound and **Fullscreen** to expand the same player. Back from fullscreen returns to preview. Back on a player control closes it. Choose another channel to switch, or **Retry** to reconnect. The searchable category picker shows all 29 imported categories and All in one grid.
- Public IPv4 HTTP(S) sources on default ports are eligible. The relay rewrites HLS links and validates clear MPEG-TS, fragmented MP4 and ADTS segments. hls.js handles standard AES-128 identity HLS with HTTPS key requests. DRM, SAMPLE-AES and custom provider headers are unsupported. Keep the gateway on a trusted network. Pairing authenticates LAN requests but does not encrypt plain HTTP.
- To turn playback off, reimport without `-EnablePlayback`. Reload the guide. Replacing the snapshot invalidates opaque child links and may interrupt playback.

No automatic playlist/guide downloads, logos, multi-provider management, or provider editing are included. These limits describe the current implementation; playback remains subject to provider authorization and target-device compatibility. No physical-TV playback result is claimed.

## Implementation

- [PowerShell importer](../scripts/import-iptv.ps1)
- [Gateway reader](../apps/gateway/src/iptv.mjs) · [HLS relay](../apps/gateway/src/iptv-relay.mjs) · [Gateway routes](../apps/gateway/src/routes.mjs)
- [Channel guide](../apps/dashboard/src/views/IptvView.vue) · [IPTV settings](../apps/dashboard/src/views/IptvSettingsView.vue) · [Player](../apps/dashboard/src/components/IptvPlayer.vue)

[Roadmap](../ROADMAP.md) · [Compatibility](../COMPATIBILITY.md)
