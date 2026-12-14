# 0006 · Independent Gaming and PC Desktop preferences

Accepted for the local dashboard on 2026-12-14.

The two modes share a view and a fixed list of launch actions. Explicit routes provide the mode. Local keys `nexus.pc.gaming.v1` and `nexus.pc.desktop.v1` each store only `preferred` (moonlight, hdmi1 or hdmi2) and `showGuide` (boolean). Missing or invalid fields default to Moonlight and a visible guide. Reset removes one key. No host addresses, credentials or session tokens belong here.

Changing a preference only reorders buttons or hides setup steps. Launch requires a user action. Both modes read the same gateway host status. It cannot establish session ownership or identify a running game.

Future session management must distinguish the active mode and ask before replacing a session. Keep the existing manual launch path available while evaluating embedded playback. See the [streaming handover](../research/game-streaming-and-emulation.md).
