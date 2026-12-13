# NAS integration aligned with DevSwarm

> Historical design; see [current progress](../../PROGRESS.md) and the shared [ecosystem plan](../../../dev-swarm-os/docs/ecosystem/README.md) for superseding source observations and target topology.

Status: planned, 2026-12-06. The direct NAS link and public status page have been verified; share configuration and filesystem access remain unverified.

**Proposed change:** The user is considering an i3-8100/H310M S2H build with 8 GB DDR4 as a complete replacement for the DNS-320L, serving NAS, media server, Nexus gateway and DevSwarm duties. The hardware, OS, storage and network design are not finalized. The existing D-Link remains the current observed device; do not migrate, erase or format its disk without a separately reviewed plan and verified backup.

## Shared topology

DevSwarm's [recorded plan](../../../dev-swarm-os/SWARM.md) identifies a private `192.168.99.0/24` management segment, historically NAS `192.168.99.1` and the prior Windows PC `192.168.99.2`. Wi-Fi remains the PC's default internet route. The user intends to use a Wi-Fi Ethernet bridge; its mode, subnet, firewall behavior and placement are not verified. A wireless bridge is not itself evidence of isolation. See the [DevSwarm feasibility report](../../../dev-swarm-os/docs/phase-0/p0-01-gateway-wake-feasibility.md) for historical findings and proposals.

```mermaid
flowchart LR
  TV[webOS TV app] -->|future authenticated API| GW[Nexus gateway on PC]
  GW -->|future controlled share access| NAS[DNS-320L storage]
  GW --> WIFI[PC Wi-Fi default route]
  NAS -. planned private path .- BRIDGE[Bridge / isolated segment]
```

The diagram describes responsibilities; the future bridge's exact connections and routing remain to be established. On the current direct connection, `192.168.99.1` reports Alt-F 1.0, DNS-320L-Ax and a mounted ext4 disk; ports 80 and 445 respond. An attempted share listing returned access denied, so accessible shares and SMB dialect remain unknown. After the user corrected the clock, a fresh status response showed the current date and the prior changed-settings warning was absent. Clock persistence and synchronization remain unverified. Nexus has made no NAS storage or configuration changes.

## Integration boundaries

- Keep the gateway on the workstation. Do not install software on the NAS or assume it can run the gateway, database, indexing or transcoding.
- The initial NAS adapter must report `unknown` until a configured and verified read-only access path exists. Failure, authentication refusal and absence of a configured share must remain distinguishable; never turn an untested capability into an `available` status.
- Design a read-only inventory of a user-selected share root. Use stable opaque media IDs; do not expose absolute paths, credentials, arbitrary filesystem access or network target selection to TV clients. Filter supported media deliberately, bound traversal and results, reject path escapes and handle symlinks, unavailable shares and disconnected networks safely.
- A share is not automatically trusted because it is on a private subnet. Keep NAS credentials on the gateway host, protect client-to-gateway traffic and authorize operations. Existing loopback-only mock API is not a production LAN interface.
- The TV and NAS address may change; configuration needs explicit validation and recovery behavior. Do not assume the old `.50.1` address is currently active or use it through a default route without verifying the selected interface.
- Any benchmarking must be agreed against a suitable test location; initial discovery should not format, initialize, repair or modify the fresh drive.

## Next evidence and gates

1. Confirm bridge physical connections, mode, subnet, reachable management path, and whether the user intends NAS internet access. Inspect routing and isolation for IPv4 and IPv6 on the new PC; do not copy old adapter names or MAC addresses.
2. Verify NAS identity, live firmware, network address and share protocol through read-only inspection on the intended path. Treat prior Alt-F evidence as historical.
3. Confirm disk and share status and obtain an explicit share root before any indexing. No credentials should be pasted into project files or logs.
4. Choose authenticated gateway transport, supported certificate trust and credential storage for the actual TV before LAN binding or real-data access. See [LAN design](../security/phase-2-lan-design.md).
5. Implement the adapter behind a mockable interface, then verify boundaries with disposable data before connecting it to the real share. Do not claim actual hardware compatibility until checked.
