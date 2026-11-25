# Hardware pipeline pressure test (Pulse)

**Everything here was run against SIMULATED hardware. No ESP32, HX711 or load cell was connected.** The real firmware source (`firmware/stocktrace_cradle/stocktrace_cradle.ino`) is compiled natively for Linux against small shims in `qa/pipeline/native/`, which stand in for Arduino `Serial`, the HX711, `Preferences`/NVS and WiFi. It runs behind a pty pair that plays the ESP32's USB-UART. The hosts under test open the pty exactly like `/dev/ttyUSB0`:

- `firmware/tools/stserial.py` (the Pi ops tool), driven through pyserial.
- The app's Web Serial pipeline. `qa/pipeline/session_bridge.mjs` feeds the captured bytes through `TextDecoder(stream)`, then `createSerialSession().pushChunk`, then `engine.connectSerial/ingestSerialEvents/disconnectSerial`, the same path `app/lib/web-serial.mjs` and `app/ui.js` use. App code is imported read-only. Pending LED and zero_report commands go back to the fake board, so the loop is closed.

Faults are injected in four ways: through the HX711 mock (mass, noise, drift, dead, rail-saturated, floating), by killing and restarting the firmware process (an MCU reboot with USB still up; NVS file and physical masses persist), by closing the pty (a cable pull), and by writing raw bytes onto either side of the wire.

```bash
python3 qa/pipeline/harness.py            # 19 scenarios, ~2.5 min; needs g++, node>=20, pyserial
python3 qa/pipeline/harness.py --only S11,S13
python3 qa/pipeline/check_flash_layout.py --merged <arduino-cli out>/stocktrace_cradle.ino.merged.bin
npm test                                   # includes tests/pipeline-serial.test.mjs (11 cases)
```

Firmware compiled with `arduino-cli` (esp32 core 3.3.13, `esp32:esp32:esp32`): 919,005 B (70 %) program, 46,628 B RAM.

## Results

"Before" = firmware/tools at `d5ec0f2` (the harness run on a clean worktree). "After" = this branch. Two full after-runs: 19/19 both times. Before: 9/19.

| # | Scenario | Expected | Before | After | Fix |
|---|---|---|---|---|---|
| S01 | Boot: ROM banner, then hello | Banner lines rejected; first JSON line is hello; LIVE | PASS | PASS | — |
| S02 | Hello delayed 3 s / 7 s | 3 s → LIVE; 7 s → timed-out at 5 s with the retry message, no commands sent | PASS | PASS | — |
| S03 | Missed hello (port opened after boot) | Browser times out; firmware answers `{"cmd":"hello"}`; stserial recovers by poking | FAIL (no hello cmd, stserial gave up) | PASS | `dd47b69`, `96863bd` |
| S04 | Cable pull mid-pick (LOADED), half a line on the wire, replug | HARDWARE LOST, cancel-only, run invalid; partial line discarded; replug → hello, still cancel-only; cancel → OPEN | PASS | PASS | — |
| S05 | Garbage device→host: non-UTF8, NUL, bad events, NaN, 20 KB line, each line in 1–7 byte chunks | Bad lines dropped, valid ones reassembled, session stays LIVE | FAIL* (harness race, not a product bug) | PASS | harness |
| S06 | Garbage host→device incl. 300-char padded `tare` and an overlong `calibrate` | One error per line, nothing executes, NVS unchanged, still responsive | **FAIL**: padded `tare` was truncated and **executed**; board stopped answering | PASS | `dd47b69` |
| S07 | 40 commands (1.4 KB) sent during a 1 s blocking tare; host stops reading 3 s | All 40 acked; no corrupt lines | **FAIL**: 10/40 acked (256 B RX buffer overflowed) | PASS | `dd47b69` |
| S08 | HX711 noise 4 g sd / 25 g sd | 4 g: no false load, load ≈ 2500 g; 25 g: no events (never stable) | PASS | PASS | — |
| S09 | Creep −10 g/s under a 2500 g tote; −30 g reading | No false unload; no load; zero_report ok:false | PASS | PASS | — |
| S10 | HX711 pinned at 0x7FFFFF | No load; one error; recovers | **FAIL**: false `load` of 29,980 g | PASS | `dd47b69` |
| S11 | Bay 2 HX711 dead | Error reported; zero_report/tare return errors for bay 2; bay 1 + LEDs keep working | **FAIL**: `zero_report`/`tare` **hung the whole board** | PASS | `dd47b69` |
| S12 | Tote moved S1→S2 with S2 lit; lift from S2 | wrong_slot bay 1 + load bay 2; unload bay 2 | PASS | PASS | — |
| S13 | 13 bad tare/calibrate args (bay 3, "1", 1.5, true, known_g 0/−500/"500"/1e39/nan/inf, zero reading) | All error; NVS and live scale unchanged | **FAIL**: after a failed calibrate, 500 g read **138,500** | PASS | `dd47b69` |
| S14 | Calibrate sent with the mass not on the bay | Refused; NVS keeps the good scale | **FAIL**: accepted, saved a bogus scale (500 g → −3012 g) | PASS | `dd47b69` |
| S15 | Reboot mid-calibrate and mid-tare | NVS keeps the last complete calibration; hello reports `calibrated` | FAIL (NVS consistent; no `calibrated` flag) | PASS | `dd47b69` |
| S16 | Restart with a new image, same NVS | 500 g reads 500 with no recalibration | PASS | PASS | — |
| S17 | Four-bin flash vs NVS (static) | nvs @0x9000–0xE000; erase sectors 0x1000–0x8000, 0x8000–0x9000, 0xE000–0x10000, 0x10000–0xF1000 never touch it; SHA256SUMS ok; esptool image-info ok; merge-bin and arduino-cli `merged.bin` byte-match each bin at its offset | PASS | PASS | dist rebuilt in `dd47b69` |
| S18 | MCU reboot at AT_BAY, USB stays up | New hello → app re-sends S1 LED; firmware re-learns the tote; lift → PLACED | PASS | PASS | — |
| S19 | stserial.py tare + zero_report over the pty; cable pull mid-session | Exit 0 with replies; pull → exit 3, one line, no traceback | FAIL (traceback, exit 1) | PASS | `96863bd` |

\* In the before-run, S05 split a line across two raw writes. Firmware output could land between the two halves, so the result depended on timing. It now writes each line atomically and splits on the host side, which is deterministic. Mid-number and mid-UTF-8 splits are also covered in `tests/pipeline-serial.test.mjs`.

## Bugs found and fixed

1. **A dead or unplugged HX711 froze the cradle.** bogde `read()` waits forever, so `tare`, `calibrate` and `zero_report` never returned, and LEDs and commands stopped working. The fix is `ScaleIO` with a 400 ms per-sample timeout. The board reports `bay N HX711 not ready` once, and `zero_report` still answers for the good bay. (S11)
2. **Rail-saturated readings became a stable "load".** These are now a reported fault, and the samples never enter the stability window. (S10)
3. **A failed calibrate left the live scale at 1.0** until reboot, so 500 g read as 138,500. The live scale is now only changed once the new value is validated. (S13)
4. **Calibrate with no mass on the bay was accepted** and saved to NVS. The reading must now move by at least 1000 counts (about 4–7 g on these cells, estimated from cell sensitivity, not measured). `known_g` must be finite and ≤ 100,000; before, `1e39` gave a scale of 0 and `inf` weights. (S13, S14)
5. **Overlong command lines were truncated and executed.** They are now rejected whole with `line too long`. (S06)
6. **Commands were lost during blocking reads.** The RX buffer went from 256 B to 4 KB, set before `Serial.begin`. (S07)
7. **calibrate kept a `tote_g` in the old units.** It now clears the loaded tote, as `tare` does. The host `CradleSimulator` had the matching parity bug: a tare with a tote on the bay fired a false unload or wrong_slot in the laptop demo. Both are fixed. (`7d22aa7`)
8. **My own first fix had a regression:** a false "HX711 not ready" right after any 1 s blocking command. S07 caught it, and the timers now restart after each command.
9. **stserial.py dumped a traceback on a cable pull** and could not recover from a missed hello. It now exits 3 with one line and pokes `{"cmd":"hello"}`. (S19, S03)

Protocol changes are additive. `hello` gains `calibrated:[b1,b2]`, which the existing tests already allowed. There is a new `{"cmd":"hello"}` command and new error messages. `fw` stays `0.1.0` because an existing test pins it, so tell builds apart by `SHA256SUMS` / `flash-pi.sh`. NVS keys are unchanged, so existing calibration survives the reflash. Details are in `firmware/WIRING.md` and `firmware/PROTOCOL.md`.

## Not fixed (app lane: Forge to decide; reported, no app files touched)

- **A1:** `web-serial.mjs` `readLoop` forwards every parsed non-hello event to `onEvent` while it is still waiting for hello. In S03 that was 112 events. Engine B7 (`639171c`) now rejects serial events without a connected cart, so the impact is contained. Gating in `readLoop` would be belt-and-braces.
- **A2:** The browser never sends `{"cmd":"hello"}`. If a board doesn't reset on open, the user gets the 5 s timeout and has to click Connect again. Suggestion: send `SerialProtocol.buildCommand("hello")` once at about 1 s. This needs `writeLines` to allow that one command before LIVE.
- **A3:** The `serial-framing.mjs` buffer has no cap for a line with no newline (found in code review; low risk, since the firmware always ends its lines). A 4–8 KB cap would bound it.
- **A4:** An MCU reboot mid-run with USB still up (S18) is invisible to the engine. The task still completes correctly because the firmware re-learns the tote, but a second `hello` mid-run is not logged or flagged. This is a product call.
- **Limits by design:** HX711 noise above about 7 g sd keeps the 20 g stability band from settling, so no load or unload fires (fail-safe; S08 at 25 g). A fresh board with no NVS reports `load` for untared bays; `hello.calibrated` lets the app warn.

## What is still simulated, and the bench checklist

The shims are not the ESP32. The HX711 mock copies bogde's public logic, including the blocking `read()`, but not the bit-banged timing. The UART model is a 4 KB+128 B ring that drops on overflow. NVS is a file with per-key atomic writes. The counts-per-gram figure (277) is an estimate. The four-bin flash was checked statically (offsets, erase sectors, image-info, merge-bin); it was never flashed.

When the hardware arrives (about 30 min, with `stserial.py` on the Pi):

1. `firmware/dist/flash-pi.sh /dev/ttyUSB0`: SHA check passes and the flash completes. Press EN; `hello` shows `calibrated`.
2. On a board that was calibrated before the reflash: `hello` says `[true,true]` and `zero_report` is within ±15 g with no recalibration (NVS survived).
3. Tare both bays, then calibrate each with the known mass. `zero_report` is ok:true; 500 g reads 500 ± 5.
4. Calibrate with no mass on the bay → `reading too small`; the next reading with the mass is still correct.
5. Unplug one HX711 DOUT (or its VDD) → `bay N HX711 not ready` within about 1 s. `zero_report` answers the other bay, LEDs still respond, and the error clears on reconnect.
6. Swap A+/A− (or overload) to pin the reading → `saturated` error and no `load`.
7. Measure the noise: 30 s empty. Record the peak-to-peak spread; it must stay inside 20 g for the stability window. Check that 20 min of creep under a tote stays far below 60 % of its mass.
8. Pull the USB cable mid-pick in Chromium → HARDWARE LOST, cancel-only. Replug → hello → tare check.
9. Press EN mid-pick (reboot without a USB drop) → the app re-sends the S1 LED and the lift still gives PLACED.
10. Open the port from `stserial.py` and from Chromium: does the DevKitC auto-reset (hello seen)? If not, confirm the `{"cmd":"hello"}` poke works (A2).
11. Send a burst of commands during a tare (`stserial.py` with 20 `led` commands) → all acked.
