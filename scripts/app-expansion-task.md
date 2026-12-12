# Nexus TV app expansion — implementation batch

Implement these related UI tasks in the existing Vue 3 app. Follow AGENTS.md, preserve current functionality and existing changes. Target Chromium 87 and local packaged file routing. Each function should be at most 50 lines.

1. Extend dashboard with compact, clearly labelled sample or unavailable sections for live TV, recordings, downloads, and connected devices. Use realistic empty states, no fabricated live numbers. Preserve existing sample label and service/activity information.
2. Add `/tv` IPTV screen with 4–6 fictional sample channels, a simple sample programme guide and selection via directional focus and Enter. Clearly say sample data and playback unavailable. No provider integration, streams or network.
3. Add `/gaming` and `/desktop` screens for PC streaming and remote desktop. Show clearly disconnected/unconfigured state, explain PC host and client handoff in simple user language. Do not create nonfunctional connect actions or claim active features. No ROMs, network calls, launcher or executables.
4. Add labelled persistent navigation entries for the new routes. Keep Dashboard sections and Library working, one app-wide spatial handler, visible focus, Back to nav, usable keyboard/remote and pointer navigation. Route views should focus an appropriate target on entry; ensure the navigation rail works at 1920x1080 and smaller widths. Use hash routing.
5. Follow existing restrained dark/teal style, explicit dark control backgrounds and contrast suitable for TV. Clear hierarchy and compact layouts, not a repetitive mosaic. Respect reduced motion. Avoid external images and dependencies.
6. Update PROGRESS.md and CHANGELOG.md with source-only status pending independent verification. Do not claim hardware validation.

Work only under `apps/dashboard/src`, PROGRESS.md and CHANGELOG.md. No shell, network, package installations, tests, builds, service or device operations, generated artifacts or gateway changes. Return a concise list of changes and known limitations.
