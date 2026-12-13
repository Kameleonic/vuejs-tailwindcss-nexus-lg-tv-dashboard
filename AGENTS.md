# Nexus TV repository instructions

## Cross-project controller

- Use the shared [SWARM controller](../dev-swarm-os/SWARM.md), [ecosystem index](../dev-swarm-os/docs/ecosystem/README.md), canonical handover, registry and contracts, and [roadmap](../dev-swarm-os/docs/ecosystem-roadmap.md). Do not copy master records.
- Present a manifest; assign bounded production and independent review to different owners. The controller verifies handoffs, tracks ECO IDs and records evidence and gaps in the shared handover.
- From DevSwarm run `node scripts/check-ecosystem.mjs --nexus ../lg-tv-nexus-dashboard` when available. If shared records are unavailable, work locally and report cross-project status as unverified.
- Preserve security gates. Delivery requires human approval bound to the exact commit and evidence.

## Repository guardrails

- Follow the project mission and safety limits in the project brief. Treat unverified device, firmware, NAS, and network details as assumptions.
- Do not perform TV rooting, firmware flashing/downgrading, system/partition edits, destructive operations, or thermal/OLED protection changes. Privileged device operations require explicit opt-in and review.
- Keep the stock webOS app independent of privileged features and optional DevSwarm connectivity.
- Verify webOS-specific claims against LG documentation and source-level or credible community evidence. State the platform/firmware scope and uncertainty.
- Keep credentials out of source and client bundles. Validate URLs, paths, and external data at trust boundaries.
- Record significant architecture choices in `docs/adr/`; keep `PROGRESS.md`, `COMPATIBILITY.md`, and `CHANGELOG.md` current.
- Separate simulator evidence from physical-device evidence. Never report unperformed tests or measurements as results.
- For implementation tasks, inspect existing conventions first and make the smallest complete change. Do not install software or change infrastructure without authorization.

