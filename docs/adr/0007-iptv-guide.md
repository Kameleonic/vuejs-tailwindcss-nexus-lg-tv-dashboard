# 0007 · Local IPTV metadata import

Accepted for the single-provider guide on 2026-12-14.

This record describes the default v1 import. [ADR 0008](0008-iptv-playback.md) adds opt-in v2 playback.

An operator imports a local playlist and optional XMLTV file on the gateway host. This keeps the TV out of provider authentication and avoids a network endpoint that accepts arbitrary feed URLs. The importer ignores embedded network instructions, discards stream and logo locations and writes a validated metadata snapshot outside the checkout. A replacement becomes visible on the next successful read.

The gateway computes Now and Next by UTC instant and exposes only public display fields behind its existing pairing policy. The dashboard displays local times. Favourites store opaque channel IDs on each device. A missing or expired schedule must never be mistaken for a failed stream.

Multiple providers will need stable provider namespaces and a favourite migration plan. Playback needs a separate design for credentials, redirect validation, provider permissions and supported media. See the [operator guide](../iptv.md).
