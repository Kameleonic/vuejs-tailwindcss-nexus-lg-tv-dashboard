# 0010 · IPTV guide matching and programme details

Status: implemented on 2026-12-15 in the Nexus checkout (uncommitted, branch `feat/iptv-guide-enrichment`). Independent review: see the DevSwarm handover. Physical webOS validation is pending.

Context: the active guide gave listings to 410 of 2,935 playlist channels (14 %). Three causes were measured on 2026-12-15 against the operator's own files, with counts only:

- The playlist and XMLTV come from different sources. The playlist is the worldwide iptv-org English list; the guide is mostly US channels plus 605 IDs in other styles.
- Matching used the exact `tvg-id` only. iptv-org IDs carry a feed suffix (`5Cops.us@UK`), so a guide listing `5Cops.us@SD` never matched.
- Only title, start and end were kept, although 97 % of programmes had a description, 77 % a sub-title, 82 % categories and 63 % an episode number.

In addition, the 100,000-programme limit counted every programme in the file, so a larger guide failed the whole import even if few of its channels were in the playlist.

## Decisions

1. **Matching order.** For each playlist channel: exact `tvg-id`; case-insensitive `tvg-id`; `tvg-id` without its `@feed` suffix; then the normalised channel name against the guide's `<display-name>`. Normalising lower-cases the name and removes bracketed tags, quality words (HD, FHD, UHD, SD, 4K, HEVC) and punctuation. It keeps `+1`.
2. **Fallbacks must be unambiguous.** A fallback is used only if it names exactly one guide channel. When several feeds share a base ID, a feed-less guide ID (`Name.us`) wins; otherwise the channel gets no listings. A name match never crosses iptv-org country codes, so `History.pl` never takes `History.us` listings.
3. **Approximate listings are labelled.** Feed and name matches store `guideMatch` (`feed` or `name`) and the guide channel's display name (`guideName`). The guide shows "≈ <name> listings", and the details panel says times may differ. A local affiliate matched to a national East-coast feed is the expected case.
4. **Undeclared IDs keep exact matching.** A guide with no `<channel>` elements, or with programmes for an undeclared ID, still matches by exact `tvg-id`. Fallbacks need declared channels. Several playlist channels can share one guide channel's programmes.
5. **Programme details.** Kept: sub-title (180 characters), description (500, with whitespace collapsed), episode (on-screen text is preferred; `xmltv_ns` becomes `S2 E5`), and up to 4 distinct categories (60 each). The same redaction applies as for titles: links and credential-like pairs are removed. CDATA is unwrapped wherever it appears in an element.
6. **Limits.** The 100,000 limit and the 1,000-per-channel limit now count only kept programmes. A separate cap of 2,000,000 scanned programmes and the existing 128 MiB expanded-size cap bound the work. If descriptions push a snapshot over 32 MiB, it is rebuilt without them before the refresh is refused.
7. **Payload shape.** The guide snapshot (`GET /api/v1/iptv`, polled every 60 s) adds only `subTitle` and `episode` to now/next, plus `guideMatch`/`guideName` per channel. Descriptions and categories come from `GET /api/v1/iptv/schedule/{channelId}`, which returns the current programme and those starting in the next 24 hours (up to 48). It uses the same auth rule as `/api/v1/iptv`. An unknown ID returns 404.
8. **Bounded parsing (from review).** `<channel>` and `<programme>` elements, and the elements inside them, are read with linear `indexOf` scans rather than regular expressions. Every programme opening tag counts towards the scan limit, and an unclosed `<channel>` or `<programme>` makes the guide invalid. Element names are case-sensitive, as in XML. Programme bodies over 64 KiB are skipped. A fallback tie is broken towards a feed-less ID only when every candidate is a feed of the same channel, so two stations that share a display name are ambiguous. A `tvg-id` that has programmes but no `<channel>` element keeps its own listings. Nested markup inside text elements is removed, and name normalisation uses ASCII word boundaries, so both implementations agree.
9. **Parity.** `scripts/import-iptv.ps1` applies the same rules. A test runs both on one fixture and requires identical channels. On the operator's real files both gave the same output for all 2,935 channels.

## Consequences

- On the operator's files, channels with listings rose from 410 to 664: 432 exact, 1 case-insensitive, 197 feed and 66 name matches; 253 of these are labelled approximate. The snapshot grew from 2.1 MiB to 9.8 MiB, and `/api/v1/iptv` is about 490 KiB.
- Feed matches can show the wrong times for affiliates in other time zones. The label is the mitigation. A matched source of the channel's own feed, as in [ADR 0011](0011-iptv-custom-guide.md), is the fix.
- Name matching can still pair two different channels that share a display name within one country. The uniqueness rule limits this, but cannot rule it out.
- Known differences: the importer uses an XML reader, so malformed XML (an undefined entity such as `&nbsp;`, or a CDATA section containing a closing tag) fails the whole import, where the gateway parser keeps going. The importer has no 64 KiB programme-body cap, because its reader is already linear.
- The PowerShell import of the real files takes about 27 s, because the importer now reads the guide twice and parses more fields.

## Verification

Run against the working tree on 2026-12-15:

- Gateway 138/138, dashboard 51/51, `vue-tsc --noEmit` clean, `vite build` clean.
- Mutation checks, each restored: feed fallback removed (5 failures), country guard removed (2), ambiguity check removed (2), unmatched programmes counted against the kept limit (1), description fallback removed (1), mixed-CDATA handling removed (4). After review: cross-channel tie-break (1), programme-only IDs ignored (1), body cap removed (1), unclosed channel tolerated (1), regex element extraction restored (1, the linear-time test).
- Desktop check in Chromium against a throwaway gateway serving a scratch snapshot: the details panel loads, the approximate-listings note appears, Back closes the panel and returns focus to the opening cell.

Not verified: the packaged webOS app, remote-control navigation through the schedule list, and a scheduled provider refresh against a live source.

See [ADR 0007](0007-iptv-guide.md), [ADR 0009](0009-iptv-providers-refresh-logos.md) and the [operator guide](../iptv.md).
