# PC game streaming setup runbook (GS-4)

Prepares the gaming PC for [ADR 0013](adr/0013-pc-game-launch.md): Sunshine on the PC, a Nexus game list, and the gateway pointed at it. Written 2026-12-18. Sunshine facts were checked against its source and docs at commit `30662b3` (2026-12-17).

**This runbook authorises nothing by itself.** Installing software, changing firewall, BIOS or network-adapter settings, and router reservations each need the owner's go-ahead. The owner carries out steps marked **(you)**. Record results using the evidence template at the end. Pairing the TV and testing on it is GS-5, covered at the end.

**Done when:**

- the PC is wired;
- Sunshine runs with its admin page reachable only from the PC;
- Sunshine's app list contains games only, plus Steam Big Picture if you choose to keep it (section 5);
- the gateway's game list matches Sunshine;
- `GET /api/v1/gaming/catalog` reports the host `free`.

## 1. Before you start

| Check | Why |
| --- | --- |
| The PC has a **wired** link to the loft switch, and Windows shows an Ethernet adapter as Up. | The PC currently uses Wi-Fi only (MT7925). Streaming games from a Wi-Fi PC to a Wi-Fi TV adds stutter and delay. Wake-on-LAN over Wi-Fi is also unreliable. |
| The monitor (or HDMI dummy plug) is connected to the **RTX 2080 SUPER**, not the motherboard's video output. | Sunshine captures from the GPU that drives the display. This PC also has AMD integrated graphics. Capturing there would skip NVENC and could run games on the wrong GPU. |
| The NVIDIA driver is current and Windows Update is finished. | Avoid a mid-test driver change. |
| `node -v` reports v22.2 or later on the machine that runs the gateway and the step 6 script. | The gateway and the catalogue script need it. |
| You know where the Nexus gateway runs. | If it runs on this same PC, use `127.0.0.1`. Wake-on-LAN is then pointless, because the gateway sleeps with the PC. Wake only helps once the gateway moves to the always-on server (ADR-001). |

```powershell
Get-NetAdapter | Where-Object Status -eq 'Up' | Select-Object Name, InterfaceDescription, LinkSpeed
```

Expect an Ethernet adapter at 1 Gbps. **(you)** Optionally reserve the PC's address in the router's DHCP settings, so the gateway setting doesn't change. Record only that a reservation exists, not the address.

## 2. Install Sunshine (you)

1. Download the installer from the official releases page: <https://github.com/SunshineStream/Sunshine/releases/latest>. On 2026-12-18, `github.com/LizardByte/Sunshine` redirected there. Get `Sunshine-Windows-AMD64-installer.msi` from the release itself, not from a mirror. (The latest stable release on 2026-12-18, v2026.914.233613, ships this MSI; Sunshine's development docs name a newer `Sunshine-Windows-installer.exe` bundle that is not in a stable release yet.) The release page lists a SHA-256 digest for each file; compare it with `(Get-FileHash <file> -Algorithm SHA256).Hash`.
2. Before running it, check the signature:

   ```powershell
   Get-AuthenticodeSignature "$env:USERPROFILE\Downloads\Sunshine-Windows-AMD64-installer.msi" | Format-List Status, SignerCertificate
   ```

   Continue only if `Status` is `Valid`. Record the signer's name. If it is unsigned or invalid, stop and report.
3. Run the installer. Its components are optional: Sunshine's docs warn against selecting them blindly. Choose the Windows service with autostart, and the firewall exclusions. Leave the rest unless you know you need it, and record what you selected.
4. Open <https://localhost:47990> on the PC. Accept the self-signed certificate warning, and create the admin username and password. Store them in your password manager only, never in Nexus, chat or notes.

## 3. Lock down Sunshine

In the web UI, **Configuration**, set these values and save. Sunshine stores them in `%ProgramFiles%\Sunshine\config\sunshine.conf`.

| Setting | Value | Reason |
| --- | --- | --- |
| `origin_web_ui_allowed` | `pc` | Only this PC can open the admin page. The default `lan` lets any device on the network try the password. |
| `upnp` | `disabled` (default) | Never let Sunshine open router ports. Streaming stays on the home network. |
| `address_family` | `ipv4` (default) | Matches the gateway, which only accepts private IPv4 hosts. |
| `encoder` | `nvenc` | Force the RTX 2080 SUPER's hardware encoder rather than "first available". |
| `sunshine_name` | e.g. `Gaming PC` | The name Moonlight shows. Avoid personal names. |
| `lan_encryption_mode` | leave at `0` for now | Encrypting home-network streams can cost performance. Decide during GS-5, after checking Moonlight TV's support. Record the choice. |

Start at H.264 1080p60 SDR on the Moonlight side (GS-5). Try HEVC, HDR or higher resolutions only after that works.

**Firewall.** Sunshine uses these ports (default base 47989):

- TCP 47984, 47989, 47990 and 48010
- UDP 47998 to 48000

The admin page (47990) is already limited to the PC by `origin_web_ui_allowed`.

The installer's firewall script adds two inbound **program** rules named `Sunshine` (TCP and UDP) with no network profile, so they apply on **every** network, including public Wi-Fi. Check them:

```powershell
Get-NetFirewallRule -DisplayName 'Sunshine' | Select-Object DisplayName, Enabled, Profile, Direction
```

If nothing is listed, the firewall component wasn't installed and the TV won't be able to connect: stop, and rerun the installer with that component. Expect `Profile` to read `Any`. With your approval, limit both rules to Private networks (run in an administrator PowerShell):

```powershell
Set-NetFirewallRule -DisplayName 'Sunshine' -Profile Private
```

Then make sure Windows marks the wired home network as Private (**Settings → Network & internet → Ethernet → Network profile type**). Otherwise the TV can't connect. **Never forward these ports on the router.**

## 4. Controllers

On Windows, Sunshine creates virtual gamepads through one of two drivers:

| Driver | Status |
| --- | --- |
| **ViGEmBus** | Free, but end-of-life. Xbox 360 and DualShock 4 emulation only. |
| **Virtual HID Broker** | A paid licence. Excluded by the roadmap's no-paid-fallback rule unless you decide otherwise. |

Without a driver, Sunshine logs that gamepad support is unavailable, and a TV-paired controller won't reach the game. Choose ViGEmBus or stop here; installing it needs your approval. Set `gamepad_driver` to `vigembus` to match.

## 5. Add games to Sunshine

Keep Sunshine's app list to **games only**. Any paired Moonlight can launch any entry, so this list is the allow-list.

- Sunshine starts with two entries: `Desktop` and `Steam Big Picture`.
- **Remove the default `Desktop` entry.** It streams the whole Windows desktop. PC Desktop mode is a separate, later decision (ROADMAP 3C).
- **For each Steam game:** **Applications → Add New**. Set **Application Name** to the title, and **Detached Commands** to `steam://rungameid/<AppID>`. The App ID is the number in the game's Steam store address (`store.steampowered.com/app/<AppID>/`). Sunshine recommends the Steam URI method as the most consistent.
- **Optional exception:** keep `Steam Big Picture` if you want Steam's own TV interface as a fallback. It is a launcher, not a game: anyone using it from the TV can start any installed Steam game. Keep it only if that is acceptable. Its built-in image is part of its ID; the step 6 script handles that.
- **Names and images:** Sunshine derives each app's ID from its name, and from its PNG image if set. Changing either changes the ID. Rebuild the Nexus list (step 6) after any such edit.
- **Order:** don't reorder or duplicate names needlessly. Duplicate names get position-based IDs, so moving entries changes them.

## 6. Build the Nexus game list

Run the helper on the PC from the Nexus checkout. It reads app names and images only, never commands. It applies Sunshine's ID rules as read from Sunshine's source; GS-5 confirms them on the device. It skips `Desktop` and creates the output folder if needed.

```powershell
node scripts/gaming-catalog-from-sunshine.mjs --out "$env:USERPROFILE\.nexus-tv\gaming\games.json"
```

If Sunshine is installed elsewhere, add `--apps <path to apps.json> --assets <path to Sunshine assets>`. The script prints a warning naming the app's position for any app it leaves out. That covers a blank name, and an image it can't resolve (variables or a relative path), in which case other apps with the same name are left out too. Fix the app in Sunshine and run the script again. A name built from variables stops the whole run, because it could change every ID.

Then edit the file:

- Shorten titles if needed.
- Add `"platform": "Steam"`.
- Optionally add `"art": "<file>.png"` for each game. Use PNG, JPEG or WebP up to 2 MB, saved **in the same folder** as `games.json`. Portrait 2:3 box art fills the tiles best.

Don't hand-edit `sunshineAppId`. See [games.example.json](../deploy/gaming/games.example.json) for the format.

## 7. Point the gateway at Sunshine

From the Nexus checkout, in the shell that starts the gateway:

```powershell
$env:NEXUS_GAMING_HOST_URL = 'http://127.0.0.1:47989'
```

```powershell
$env:NEXUS_GAMING_CATALOG_FILE = "$env:USERPROFILE\.nexus-tv\gaming\games.json"
```

```powershell
npm run gateway:start
```

If the gateway runs on another machine, use the PC's private address instead of `127.0.0.1`. A gateway listening on a network address requires a paired-TV token, so the `Invoke-RestMethod` check below returns 401 there; use the dashboard check instead. The gateway accepts only plain-HTTP private addresses, and defaults to port 47989 if none is given. Node.js 22.2 or later is required.

Check the host directly. Look only at `<state>`, which should read `SUNSHINE_SERVER_FREE`. Don't copy `<uniqueid>` into chat or notes.

```powershell
[regex]::Match((curl.exe -s http://127.0.0.1:47989/serverinfo), '<state>([^<]+)</state>').Groups[1].Value
```

Check the gateway sees it. Expect `ok`, then `free`, then your number of games:

```powershell
$c = Invoke-RestMethod http://127.0.0.1:8787/api/v1/gaming/catalog; $c.catalog; $c.host.state; $c.games.Count
```

Open the dashboard's **Gaming** screen in a desktop browser. The top panel and the Games heading should both say **PC ready**, with your games shown. Choosing a game there shows "Browser preview…": that is expected, because only the TV can open Moonlight.

If `catalog` reads `invalid`, the gateway log names the problem, for example a duplicate ID or art outside the folder.

## 8. Wake-on-LAN (optional, you)

Only worth setting up once the gateway runs on an always-on machine.

1. **BIOS:** enable wake from PCI-E or LAN. The option name varies by firmware version; record the name you used.
2. **Device Manager → the Ethernet adapter:**
   - **Power Management:** allow the device to wake the computer, and only with a magic packet.
   - **Advanced:** Wake on Magic Packet enabled.
3. **Windows Fast Startup:** wake from a full shutdown often needs it turned off; wake from sleep usually works without changing it.
4. **Gateway:** set `NEXUS_GAMING_WOL_MAC` to the Ethernet adapter's MAC address. Optionally set `NEXUS_GAMING_WOL_BROADCAST` to the subnet broadcast address, such as `192.168.x.255`. Keep both in the gateway's environment only, never in the repo.
5. **Test:** put the PC to sleep, choose a game on the Gaming screen, and record the time until the screen moves past "Waking the PC…".

## 9. Rollback

- **Uninstall Sunshine:** Windows **Settings → Apps → Installed apps → Sunshine → Uninstall**. Then check that `Get-NetFirewallRule -DisplayName 'Sunshine'` finds no rules. If it still finds them, remove them with `Remove-NetFirewallRule -DisplayName 'Sunshine'` in an administrator PowerShell.
- **Gateway:** unset `NEXUS_GAMING_HOST_URL` and `NEXUS_GAMING_CATALOG_FILE`, and restart it. The Gaming screen goes back to "No PC streaming host configured". The manual Moonlight and HDMI buttons are unaffected.
- **Other settings:** revert any BIOS or adapter wake settings you changed.

## Evidence template (redacted)

Copy into the shared handover. Leave out addresses, MAC, `uniqueid`, serials, credentials and game library details beyond a count.

```text
GS-4 · <date> · operator: <initials>
Wired link: <adapter description> at <speed>            Display on RTX 2080 SUPER: yes/no
Sunshine: version <x>, signature <Valid/other>, signer <name>, components <service, firewall, …>
Config: origin_web_ui_allowed=pc, upnp=disabled, encoder=nvenc, lan_encryption_mode=<0/1>
Firewall: Sunshine rules profile <Any/Private>; home network profile Private: yes/no; no router port forwards: yes/no
Gamepad driver: <ViGEmBus vX / none>
Sunshine apps: <n> games, Desktop removed: yes/no
Catalogue: <n> games, gateway catalog=ok, host=free
Wake-on-LAN: not configured / sleep→ready in <s> s
Deviations and open issues:
```

## Next: GS-5 on the TV (needs separate approval)

1. Enable LG Developer Mode, then install the Moonlight TV release, after reviewing its source and licence.
2. Pair Moonlight with the PC: Moonlight shows a PIN; enter it on the PC at <https://localhost:47990> under **PIN**.
3. From Nexus Gaming, choose a game and record the results:
   - whether Moonlight opened straight into **the right** game for each tile (this is the device check of the catalogue IDs);
   - first frame;
   - controller input;
   - 1080p60 latency and audio sync;
   - quitting and resuming;
   - Back/exit behaviour.

Developer Mode expires and removes its apps, so plan the test inside one session.
