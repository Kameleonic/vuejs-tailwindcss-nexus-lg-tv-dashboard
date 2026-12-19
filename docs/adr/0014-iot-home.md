# ADR 0014: IoT Home and read-only device status

Date: 2026-12-19

Scope: NEX-004 / ECO-55

## Decision

IoT Home uses a device list and a separate detail panel. The first device is the Beko WDEY854P44QG washer-dryer. The gateway owns the device catalogue. New devices can use the same list and generic status details, while washer-specific fields stay in the washer detail view.

The paired dashboard reads `GET /api/v1/devices` on the Nexus gateway. The gateway reads only explicitly mapped state entities from Home Assistant on `127.0.0.1:8123` with a dedicated Home Assistant token. The response exposes a Nexus device ID, display name, kind, optional room, state, availability, freshness and known appliance fields. Credentials, raw Home Assistant attributes and appliance controls stay outside the TV interface. [Home Assistant REST API](https://contributors.home-assistant.io/core/internals/rest-api/#get-apistatesentity_id)

This slice polls while IoT Home is open and can show a completion alert after observing a fresh cycle transition on that page. The gateway shares polls over a 10-second interval. It treats each report as stale after 120 seconds, based on Home Assistant's report timestamp. An integration that writes state only when a value changes can therefore show a stale state even while its device is reachable. Verify HomeWhiz’s cadence with the actual washer before relying on the display. [Home Assistant state timestamps](https://www.home-assistant.io/docs/configuration/state_object/)

## Configure the gateway

Complete Home Assistant and HomeWhiz setup and confirm the actual entity IDs and units in Home Assistant. Provide `NEXUS_HOME_ASSISTANT_TOKEN` to the gateway process through its private environment and use a dedicated non-admin Home Assistant account. Enter HomeWhiz credentials in Home Assistant. Leave the existing Nexus pairing and network settings in place.

Set `NEXUS_IOT_DEVICES_JSON` to a JSON array. The entity IDs in this example are placeholders. Use a numeric sensor reporting minutes for `remaining_min` and a binary sensor whose `on` state means locked for `door_locked`. Add further opted-in devices as entries with distinct stable IDs, then restart the gateway with the updated configuration. `entities.state` is required. Supply the remaining fields when their meaning is confirmed.

```json
[
  {
    "id": "beko-washer-dryer",
    "name": "Beko washer-dryer",
    "kind": "washer_dryer",
    "entities": {
      "state": "sensor.example_washer_state",
      "programme": "sensor.example_washer_programme",
      "remaining_min": "sensor.example_washer_remaining_minutes",
      "door_locked": "binary_sensor.example_washer_door_locked"
    }
  }
]
```

Before a physical test, confirm the paired gateway returns a fresh state from a real cycle, then compare the displayed phase, time remaining and door state with the appliance. To disconnect the feature, remove the mapping and token from the gateway process environment, restart the gateway and revoke the dedicated token in Home Assistant.
