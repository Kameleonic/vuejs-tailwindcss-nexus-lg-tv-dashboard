# ADR-0002: Chromium 87 CSS and packaged routing

- **Status:** Accepted for the first shell
- **Date:** 2026-12-05

## Context

The target launch platform is webOS TV 22, which LG maps to Chromium 87. Tailwind CSS v4 documents a Chrome 111 minimum. The packaged webOS app uses local files; no web server rewrite behavior is assumed.

## Decision

- Use Tailwind CSS v3.4 for the TV app until the webOS target changes.
- Set the production JavaScript build target to `chrome87` and keep CSS to features supported by the platform or provide a fallback.
- Use Vue Router hash history so in-app navigation works from a packaged entry page.
- Keep the browser simulator on the same app bundle so it cannot drift from the TV UI.

## Consequences

- The toolchain is modern on the development host while generated CSS/JS respects the older TV browser.
- Browser preview is useful for UI work but is not proof of remote-control, video-decoder, or physical-device behavior.
- Revisit this decision if the installed TV platform differs from the model's launch platform.

## Sources

- [LG web engine table](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)
- [Tailwind v4 browser requirements](https://tailwindcss.com/docs/upgrade-guide)
- [Vue TypeScript/Vite guidance](https://vuejs.org/guide/typescript/overview.html)

