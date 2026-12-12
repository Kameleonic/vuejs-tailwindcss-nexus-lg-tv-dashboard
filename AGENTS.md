# Nexus TV repository instructions

- Follow the project mission and safety limits in the project brief. Treat unverified device, firmware, NAS, and network details as assumptions.
- Do not perform TV rooting, firmware flashing/downgrading, system/partition edits, destructive operations, or thermal/OLED protection changes. Privileged device operations require explicit opt-in and review.
- Keep the stock webOS app independent of privileged features and optional DevSwarm connectivity.
- Verify webOS-specific claims against LG documentation and source-level or credible community evidence. State the platform/firmware scope and uncertainty.
- Keep credentials out of source and client bundles. Validate URLs, paths, and external data at trust boundaries.
- Record significant architecture choices in `docs/adr/`; keep `PROGRESS.md`, `COMPATIBILITY.md`, and `CHANGELOG.md` current.
- Separate simulator evidence from physical-device evidence. Never report unperformed tests or measurements as results.
- For implementation tasks, inspect existing conventions first and make the smallest complete change. Do not install software or change infrastructure without authorization.

