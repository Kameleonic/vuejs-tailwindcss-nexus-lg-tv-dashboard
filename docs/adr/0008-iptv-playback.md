# 0008 · Opt-in IPTV playback

Accepted for desktop preview on 2026-12-14. Physical webOS validation is pending.

The default import remains metadata-only. With explicit playback enabled the gateway snapshot stores eligible HLS URLs in plaintext. Treat it as a secret and keep it outside the repository and web root. The public guide projects only approved metadata and an optional availability flag. Source availability does not establish reachability.

The browser selects a channel ID. The gateway loads the corresponding URL, resolves and pins a public IPv4 address, checks redirects, and rewrites approved manifest references to temporary opaque IDs. Changing the import invalidates those references. No TV API accepts arbitrary media URLs. The relay limits concurrency, transfer size and duration. LAN requests require bearer authentication. The loopback development path requires a custom header and uses the existing origin checks.

The dashboard loads hls.js on demand and uses one Media Source Extensions player through preview and fullscreen. Ordinary [HLS identity AES-128](https://www.rfc-editor.org/rfc/rfc8216#section-4.3.2.4) is handled by the player. The relay requires HTTPS for those upstream key requests. Keys and media pass to the player over the configured gateway connection, so use a trusted network. No DRM licensing or provider sign-in support is included.

See [operator instructions](../iptv.md) and [verification](../../PROGRESS.md). Recheck package size, audio, decoder performance, Back handling and stream failure recovery on the target TV.
