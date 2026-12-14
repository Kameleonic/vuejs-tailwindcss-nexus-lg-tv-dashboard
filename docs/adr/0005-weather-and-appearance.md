# 0005 · Local appearance and optional forecast

The gateway extends the cached current weather response with optional forecast data. Daily and hourly values are grouped in the provider timezone. Existing clients can ignore the new field. An unavailable forecast must leave the clock and dashboard usable.

Studio stores validated theme IDs, wallpaper IDs, motion choices, idle delay and shortcut order on the client. Only packaged assets are selectable. System reduced motion takes priority. The five-minute default can be changed or disabled.

Ambient mode overlays the current route, consumes the first wake action and restores focus. Editing, pairing, active media, camera use and ring notifications take priority. No device-level screensaver, power or protection settings are modified.
