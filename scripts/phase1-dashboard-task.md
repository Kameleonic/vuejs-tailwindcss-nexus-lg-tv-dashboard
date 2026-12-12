# Batched implementation task: Nexus dashboard shell

You are the low-cost implementation executor. Implement the first webOS dashboard vertical slice described in `docs/architecture/phase-1-shell-contract.md` and obey the repository `AGENTS.md` and safety rules.

## Required work

- Create a minimal npm workspace and Vue 3 + TypeScript app under `apps/dashboard` using Vite, Vue Router, Pinia, and Tailwind CSS **v3.4**.
- Production JavaScript must target Chromium 87 (`chrome87`). Keep CSS compatible with Chromium 87; do not use Tailwind v4.
- Use Vue Router hash history for packaged-file compatibility.
- Implement a 1920×1080-friendly, calm dark cinema dashboard: restrained teal focus color, persistent left navigation, broad featured-media surface, small service/activity regions, and visible `SIMULATOR · SAMPLE DATA` labeling. Avoid generic card mosaics.
- Add a clearly bounded sample `DashboardRepository` and Pinia store using the types in the contract. Mark all sample content as sample; do not imply hardware or services are connected.
- Add directional remote focus for explicit focusable elements, Enter activation, and Escape/Back-to-navigation behavior. Use standard buttons/links and visible focus styling.
- Keep each Vue component and function small (target no more than 50 implementation lines per atomic unit).
- Add root workspace scripts for dashboard dev and build; add a typecheck script if it fits cleanly.

## Boundaries

- Work only in `apps/dashboard` and the root `package.json`/`package-lock.json` if needed.
- Do not edit Phase 0 research or architecture contracts.
- Do not add a test framework or tests, run tests/builds, install packages, deploy to a TV, access hardware, or change networking. The orchestrator handles any necessary package installation and read-back separately.
- Do not implement backend integrations, real playback, external art downloads, unsupported webOS APIs, or secrets.
- Do not claim testing or hardware compatibility.

## Return

Make the requested files directly, then return a concise list of files changed, important choices, and any unresolved issue. Do not use shell tools; only read/write/edit files within the workspace.
