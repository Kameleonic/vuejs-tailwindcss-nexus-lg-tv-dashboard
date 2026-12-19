# 0011 · Custom guide for iptv-org channel IDs

Status: **proposed** on 2026-12-15. Phases A and C are implemented (commit 29e5ea3; the review fixes are producer-verified only). Phase B ran once on 2026-12-16 with operator approval; the first site blocked it (see below). Phase D is not started.

## Context

[ADR 0010](0010-iptv-guide-matching-and-details.md) raised coverage from 410 to 664 of 2,935 channels by matching better against one third-party XMLTV file. The remaining 2,239 channels have no listings because that file does not contain them. 253 of the 664 show another feed's schedule and are only approximate. Better matching cannot fix either problem. A guide that contains the playlist's own channels is needed.

The playlist uses iptv-org IDs (`Name.cc@Feed`). iptv-org publishes the inputs for such a guide. Facts below were read from the project READMEs on 2026-12-15; recheck them before building.

- **[iptv-org/api](https://github.com/iptv-org/api)** serves `https://iptv-org.github.io/api/guides.json`. Each entry maps a `channel` and `feed` to a listings `site`, `site_id`, `site_name` and `lang`. `channels.json`, `feeds.json` and `blocklist.json` are alongside.
- **[iptv-org/epg](https://github.com/iptv-org/epg)** is a grabber that writes XMLTV from a custom `*.channels.xml` file (`<channel site lang xmltv_id site_id>`). The command is `npm run grab --- --channels=… --output=… --days=… --maxConnections=1 --delay=… --gzip`. It needs Node ≥ 18.18. It has no built-in scheduler or server, but its Docker image (`ghcr.io/iptv-org/epg`) grabs on a cron schedule (default daily at 00:00 UTC) and serves `guide.xml`. The licence file is the Unlicense. The README warns that sites may block heavy use.

## Proposed decisions

1. **A separate guide builder, not part of the gateway.** The grabber runs as its own process or container on the gateway host (later, the NEX-001 server), under a pinned commit or image digest with scripts disabled at install. The gateway never runs third-party scrapers in its own process.
2. **Channel list from the playlist, with no secrets.** On refresh, the gateway writes `<providerId>.ids.json` next to the snapshot. It lists the provider's `tvg-id` values and how each matched. These are public iptv-org identifiers, never addresses. `scripts/build-epg-channels.mjs` joins the file with `guides.json`. It keeps channels that are unmatched or matched approximately, skips blocklisted ones, picks one site per channel from an operator site allowlist (English first), and writes `custom.channels.xml`.
3. **Local guide source.** A provider can have a second guide source: a local file set only by the operator with `NEXUS_EPG_FILE`. The API cannot set it, so it cannot be used to read arbitrary files, and the public-address fetch rule for remote addresses is unchanged. The same size limits and parser apply.
4. **Merge order.** Each channel takes its listings from the first source that gives it an exact or case-insensitive match. The ADR 0010 feed and name fallbacks apply only after every source is tried for an exact match. A custom-built exact listing therefore replaces an approximate one. An exact match with no programmes is not a listing: it never hides an approximate match that has programmes. A malformed optional local file is skipped; a malformed remote guide still fails the refresh.
5. **Polite grabbing.** One connection, a delay between requests, 2 days of listings, and runs twice a day. The site allowlist starts small and is extended deliberately. A site that blocks requests or changes its format is dropped from the allowlist, not retried in a loop.
6. **Freshness is visible.** The guide warns when a source's last programme ends within 6 hours. IPTV Settings shows per-provider coverage (exact / approximate / none) from the counts that refresh already returns, plus the builder's last successful run. A failed build keeps the previous guide.
7. **Operator responsibility.** Listing sites have their own terms. Before a site goes on the allowlist, the operator confirms they may fetch it for personal use. No credentials, cookies or proxies are configured for the grabber.

## Phases and acceptance evidence

| Phase | Work | Evidence to accept |
| --- | --- | --- |
| A | IDs file on refresh; `build-epg-channels.mjs` with fixture-based tests | Generated channels file from a fixture `guides.json`; no addresses in the IDs file (test). |
| B | Pinned grabber run by the operator for one allowlisted site and about 50 UK channels | Run log with counts; XMLTV passes the existing parser; coverage before and after. |
| C | `NEXUS_EPG_FILE` second source and merge order | Tests: exact beats approximate, a stale or missing local file keeps remote listings, size limits apply. |
| D | Scheduled builds, freshness warning and coverage in settings | Two consecutive scheduled runs; desktop UI check; then packaged webOS check. |

Non-goals: hosting a public guide, scraping behind sign-in, programme images, and automatic site discovery.

## Phase B run · 2026-12-16

- **Approval:** the operator allowlisted mytelly.co.uk and freeview.co.uk and approved downloading iptv-org's public guides.json and blocklist.json, and one pinned grab.
- **Coverage potential:** of 2,502 playlist channels without exact listings, 759 have a site in guides.json with the builder's feed rule, including 103 of 168 UK channels; none are blocklisted. guides.json uses two-letter language codes (en), so the builder now accepts en as English and writes lang="en".
- **Grabber:** iptv-org/epg at b0320dd, installed with npm ci --ignore-scripts; api:load run separately; no proxy or credentials. Run: --days=2 --maxConnections=1 --delay=2000 --timeout=30000.
- **freeview.co.uk excluded:** its parser requests details for every programme directly, outside the grabber's delay and connection limit, so it breaks decision 5. It stays off until it can run with the detail requests limited or switched off.
- **mytelly.co.uk result:** 136 requests in 4 min 39 s. Requests 1–17 returned 416 programmes for 9 channels; every request from 18 on got HTTP 405. The site blocked the grabber, so under decision 5 it is not retried in a loop.
- **Validation:** the 94,697-byte output declares 68 channels and passes the gateway parser as a source. Merged first, it raises channels with listings from 664 to 673 (exact from 411 to 420; approximate unchanged at 253). The new listings cover 16 Dec only.
- **Not done:** NEXUS_EPG_FILE is not set, so the live guide is unchanged. Match counts include declared channels with no programmes (exact rose by 67 for 9 real gains), so settings coverage should count channels with listings, not matches.

## Risks

- Sites change or block requests, so coverage per site will drift. This is mitigated by the allowlist, failure keeping the last guide, and per-site counts.
- `guides.json` may list several sites for one channel, and their data quality differs. The first choice comes from the allowlist order; later work could score sites by how many programmes they return.
- Running Node and a scraper on the always-on host adds attack surface. Use a pinned version, a separate low-privilege account or container, no inbound port, and write only to the guide output folder.

Dependencies: NEX-004 (Nexus TV), with the always-on builder later moving to NEX-001 (Server). ECO gates: ECO-30 (TV), ECO-45 (media), ECO-50 (resilience), ECO-60 (human approval).
