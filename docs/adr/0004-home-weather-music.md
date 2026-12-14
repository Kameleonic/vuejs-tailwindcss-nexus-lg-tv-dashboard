# ADR 0004 — Home, weather and Music V1

**Status** Implemented in source, 2026-12-13. Physical TV verification is pending.

## Decision

- Home puts featured media and shortcuts first. Sample content is labelled, with the viewing-progress row limited to sample mode. The existing gateway, activity, and doorbell flows remain accessible.
- Home and Music read time from the client device. Weather uses the local gateway's authenticated policy and an optional client-stored UK town. The gateway resolves the town and fetches weather from Open-Meteo, with cached readings marked stale when applicable. With no town override, the gateway uses its configured coordinates. Missing weather leaves the time and date available.
- Music draws the aurora in-app and analyses only user-selected local audio. Spotify is an external handoff to the installed app through Application Manager, using the community-reported candidate ID `spotify-beehive`. The desktop control opens Spotify's website. [LG Application Manager](https://webostv.developer.lge.com/develop/references/application-manager) · [Community app ID list](https://github.com/griches/lgtvremote-cli#supported-app-shortcuts)

## Evidence and limits

Desktop browser checks covered Home at 1280×720, Music aurora rendering, and Back returning Home. Target webOS TV 24 firmware, native Spotify launch, local audio file selection and analysis, and live weather through a deployed gateway remain unverified.
