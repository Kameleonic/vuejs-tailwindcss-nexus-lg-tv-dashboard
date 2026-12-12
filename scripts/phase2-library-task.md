# Batched implementation task: sample library

Implement the next Nexus TV app slice. Follow repository AGENTS.md and keep implementation functions under 50 lines each. The orchestrator will review and verify your work.

## Visual direction

Calm dark cinema workspace, restrained teal focus, clear ten-foot typography. Retain the established dashboard look. Use a navigation rail and a media library workspace with a prominent selected item and a compact browsable list. Avoid decorative card grids. Provide visible focus and short useful labels. Transitions must be subtle and respect reduced motion.

## Tasks

1. Extend the existing hash router with a `/library` route. Make the navigation rail persistent across dashboard and library. Keep Dashboard, Library and existing dashboard section navigation functional; avoid duplicate keyboard handlers and preserve focus on route changes and Back/Escape. Keep routes usable in packaged `file://` mode.
2. Add a typed in-memory catalogue of 4–6 clearly fictional sample items with titles, short descriptions and media types. Mark the library sample data visibly. No external images or network requests.
3. Implement a Library view where directional remote/keyboard navigation selects items, and Enter or an explicit button opens or updates details. Allow return to navigation. Use semantic links/buttons, accessible names, obvious focus, and work at 1920x1080 and smaller windows. Never imply playback or connections are available.
4. Keep Vue 3, TypeScript, existing Pinia/router patterns and Chromium 87 target. Do not add dependencies or alter the gateway.
5. Update PROGRESS.md and CHANGELOG.md to say source changes are pending orchestrator verification. Do not claim tests, builds or device validation.

## Boundaries

Work in `apps/dashboard/src`, PROGRESS.md and CHANGELOG.md only. Do not run shell commands, tests, build, install packages, start servers, deploy to TV, access devices, network or external services. Do not touch generated dist or the gateway. Preserve existing user changes. After editing, return changed files and limitations.
