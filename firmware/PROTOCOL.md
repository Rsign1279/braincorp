# StockTrace cradle serial protocol

Firmware `0.1.0`. USB CDC serial (the DevKitC on-board USB-UART) at **115200 8N1**, no flow control, no Wi-Fi. Framing is one JSON object per line, `LF` or `CRLF` terminated. Command lines longer than 240 characters are rejected whole with `{"t":"error","msg":"line too long"}` (never truncated and executed). The device keeps a 4 KB receive buffer, so commands sent while it is inside a ~1 s `tare` / `calibrate` read are queued, not dropped. The laptop is the host: it opens the serial port, reads events, and writes commands.

QR codes are **laptop-side only**. The firmware never scans. Payload format is defined in `SPEC.md` (plain text such as `ST:BAY:A2`, `ST:TOTE:01`, `ST:SKU:CEREAL-A`).

Bay numbers in this protocol are the two **cradle** slots: **bay 1 = S1 (left)**, **bay 2 = S2 (right)**. Each bay has its own load cell and HX711.

Host parser (no dependencies): `firmware/host/serialProtocol.mjs` (`SerialProtocol` and `CradleSimulator`). Use the simulator for the laptop-only demo; the ESP32 is the source of truth once the cart is plugged in.

## Events (device → laptop)

| `t` | Required fields | When |
|---|---|---|
| `hello` | `fw` (string), `calibrated` ([bool, bool], NVS has a saved calibration for bay 1 / bay 2) | Once after boot, and in reply to `{"cmd":"hello"}` |
| `weight` | `bay` (1 or 2), `g` (number, grams), `stable` (bool) | Each new HX711 sample (~10 Hz per bay) |
| `load` | `bay`, `g` | Tote placed: stable weight ≥ `MIN_LOAD_G` (default 50 g) |
| `unload` | `bay`, `g`, `tote_g` | SPEC R5: the **lit** cradle slot lost ≥ 60 % of that tote's mass and held steady |
| `wrong_slot` | `bay`, `g`, `tote_g` | Same drop on a cradle slot whose LED is **not** on |
| `zero_report` | `bay`, `g`, `limit_g` (15), `ok` (bool) | Response to `zero_report`; `ok` is `abs(g) ≤ 15` |
| `ack` | `cmd` | Command accepted |
| `error` | `msg`, optional `bay` | Command or calibrate failure, or a load-cell fault (see below) |

Extra fields are allowed and should be ignored if unknown.

Examples:

```json
{"t":"hello","fw":"0.1.0","calibrated":[true,true]}
{"t":"weight","bay":1,"g":123.4,"stable":true}
{"t":"load","bay":1,"g":850.2}
{"t":"unload","bay":1,"g":12.0,"tote_g":850.2}
{"t":"wrong_slot","bay":2,"g":8.5,"tote_g":840.0}
{"t":"zero_report","bay":1,"g":2.1,"limit_g":15.0,"ok":true}
{"t":"ack","cmd":"tare","bay":1,"g":0.2}
{"t":"error","msg":"unknown cmd"}
{"t":"error","msg":"bay 2 HX711 not ready (check DOUT/SCK/power)","bay":2}
```

Load-cell fault errors (reported once per fault, cleared when good samples return):

- `bay N HX711 not ready (check DOUT/SCK/power)`: no sample for 1 s (amplifier unplugged or unpowered). `tare` / `calibrate` on that bay return this instead of hanging; `zero_report` sends `zero_report bay N: HX711 not ready ...` for that bay and still reports the other bay.
- `bay N HX711 saturated (check load cell wiring or overload)`: the 24-bit reading is pinned at a rail. Those samples are never used for weight, load or unload.

## Commands (laptop → device)

| `cmd` | Fields | Effect |
|---|---|---|
| `led` | `slot` (see below), `on` (bool) | Turn one LED on or off |
| `leds_off` | — | All LEDs off |
| `tare` | `bay` (1 or 2) | Tare that bay (empty cradle), persist offset in NVS |
| `calibrate` | `bay`, `known_g` (> 0, grams) | Set scale from the current reading and a known mass; persist in NVS. `known_g` must be finite, > 0 and ≤ 100000. The mass must move the reading by at least 1000 counts (about 4–7 g on these cells), else `calibrate failed: reading too small; put the known mass on the bay`. A failed calibrate leaves the live scale and NVS unchanged. `known_g` is a runtime value, not compiled in — send the actual mass used. See `WIRING.md` for a recommended mass on TAL220B 5 kg vs TAL220 10 kg; confirm the label first. |
| `zero_report` | — | Report both bays' unloaded readings for pre/post-run drift logs |
| `hello` | — | Re-send `hello` without a reset (for a host that opened the port after boot) |

`slot` must be one of: `S1`, `S2`, `A1`, `A2`, `A3`, `B1`, `B2`, `B3`. Case-sensitive.

Examples:

```json
{"cmd":"led","slot":"S1","on":true}
{"cmd":"led","slot":"B3","on":true}
{"cmd":"leds_off"}
{"cmd":"tare","bay":1}
{"cmd":"calibrate","bay":1,"known_g":500}
{"cmd":"zero_report"}
{"cmd":"hello"}
```

## LED rule

Two groups, independent of each other:

- Cradle: `S1`, `S2`. At most one on at a time.
- Shelf: `A1`–`A3`, `B1`–`B3`. At most one on at a time.

`{"cmd":"led","slot":"S1","on":true}` turns `S2` off but leaves a shelf LED alone. The same for a shelf slot versus the other shelf slots. `leds_off` clears both groups. `on: false` turns only that slot off.

This matches SPEC v0.1: the cart-slot LED tells the stocker which tote to take (MVP). **Boot state:** all eight LEDs (`S1`, `S2`, `A1`–`B3`) are driven LOW in `setup()` before `hello`; the firmware never turns an LED on by itself.

Per SPEC `c4b521a`, shelf LEDs are **off by default** and stay off for ST-M1: the firmware answers a shelf-slot `led` command with an `error`, and `SerialProtocol.validateCommand` rejects it unless called with `{ shelfLeds: true }`. Enabling them needs a rebuild with `-DSHELF_LEDS_ENABLED=1` and a spec change (only if Rahul confirms store-shelf lights). A shelf LED being on does **not** count as the "lit slot" for R5. Only `S1` / `S2` do.

## Detection rules (aligned with SPEC v0.1)

A bay is **stable** when the last **10** samples have `max − min ≤ 20 g`. At the HX711 default of 10 samples/s (SparkFun RATE jumper closed) that window is about 1 s.

- **Load:** the bay was empty, then a stable mean ≥ 50 g (`MIN_LOAD_G`, firmware default; not in the SPEC). That mean is stored as the tote's calibrated mass (`tote_g`).
- **Unload (R5):** that bay's cradle LED is on, and the stable mean has dropped by **≥ 60 %** of `tote_g`.
- **Wrong slot (R5):** the same drop, but that bay's cradle LED is off (including when no cradle LED is on).
- A drop of less than 60 % (for example taking items out but leaving the tote) is not an unload.
- **Scale health:** before and after each scored run, the host sends `zero_report` with the cradle empty. A run is invalid if either bay has `ok: false` (`|g| > 15`). The firmware reports the reading; the laptop applies the scoring rule.

`tare` and `calibrate` both forget a loaded tote on that bay (its `tote_g` was measured against the old zero or scale), so a tote left on the bay fires a fresh `load`, never a false `unload`.

`tare` and `calibrate` write the scale factor and offset to ESP32 NVS (`Preferences`, namespace `stcradle`) so they survive reboot. Always tare and check `zero_report` at the venue; see `WIRING.md`.

## Host usage

```js
import { SerialProtocol, CradleSimulator } from "./firmware/host/serialProtocol.mjs";

SerialProtocol.parseLine(line);          // { ok, value } or { ok: false, error }
SerialProtocol.validateEvent(obj);       // { ok } or { ok: false, error }
SerialProtocol.validateCommand(obj);
SerialProtocol.buildCommand("led", { slot: "S1", on: true }); // string with "\n"

const sim = new CradleSimulator();
sim.handleCommand(SerialProtocol.buildCommand("tare", { bay: 1 }));
sim.feedWeight(1, 800);                  // weight / load / unload / wrong_slot events
```

Library on the device: [bogde/HX711](https://github.com/bogde/HX711).
