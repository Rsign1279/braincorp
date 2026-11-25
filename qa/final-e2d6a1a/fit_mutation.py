#!/usr/bin/env python3
"""Sentinel final: mutate electronics_fit.json in a scratch copy and confirm check_fit.py fails."""
import copy, json, shutil, subprocess, sys, os
SRC = os.path.join(os.path.dirname(__file__), "../../cad")
base = json.load(open(f"{SRC}/electronics_fit.json"))
def port(d, part, pid): return next(p for p in d["parts"][part]["ports"] if p["id"] == pid)
def run(d):
    w = "/tmp/qa-fit-mut/cad"; shutil.rmtree(w, ignore_errors=True); shutil.copytree(SRC, w)
    json.dump(d, open(f"{w}/electronics_fit.json", "w"))
    r = subprocess.run([sys.executable, f"{w}/check_fit.py"], capture_output=True, text=True)
    return r.returncode, [l for l in r.stdout.splitlines() if l.startswith("FAIL")], r.stdout.strip().splitlines()[-1] if r.stdout.strip() else r.stderr[-200:]
muts = [
  ("baseline (no change)", lambda d: None, False),
  # The rule is cutout >= plug overmold + 2 x fit clearance (lo = 0.2): Micro-B needs >= 11.0 x 8.9, Type-C >= 12.75 x 6.9.
  ("ESP32 micro-USB cutout_w 12.0 -> 11.5 (still >= 11.0: rule allows it)", lambda d: port(d, "esp32_devkitc_v4", "micro_usb")["cutout_w"].update(v=11.5), False),
  ("ESP32 micro-USB cutout_w 12.0 -> 10.9 (below plug + clearance)", lambda d: port(d, "esp32_devkitc_v4", "micro_usb")["cutout_w"].update(v=10.9), True),
  ("ESP32 micro-USB cutout_h 9.5 -> 8.8 (below plug + clearance)", lambda d: port(d, "esp32_devkitc_v4", "micro_usb")["cutout_h"].update(v=8.8), True),
  ("ESP32 micro-USB cutout 12 x 9.5 -> old 8 x 8 (3ac126a value)", lambda d: (port(d, "esp32_devkitc_v4", "micro_usb")["cutout_w"].update(v=8.0), port(d, "esp32_devkitc_v4", "micro_usb")["cutout_h"].update(v=8.0)), True),
  ("Micro-B plug overmold width 10.6 -> 12.0 (plug-body check)", lambda d: port(d, "esp32_devkitc_v4", "micro_usb")["plug_w"].update(v=12.0), True),
  ("Type-C plug overmold height 6.5 -> 8.0 (plug-body check)", lambda d: port(d, "rpi5", "usbc_power")["plug_h"].update(v=8.0), True),
  ("Type-C cutout_w 13.0 -> 12.6 (jack 9 fits, plug 12.35 + 0.4 does not)", lambda d: port(d, "rpi5", "usbc_power")["cutout_w"].update(v=12.6), True),
  ("bay H 31 -> 30", lambda d: d["layout"]["bay"]["H"].update(v=30.0), True),
  ("bay H 31 -> 29", lambda d: d["layout"]["bay"]["H"].update(v=29.0), True),
  ("HX711 hole (27.94,2.54) -> (26,2.54), still inside PCB", lambda d: d["parts"]["hx711_sparkfun"]["holes"]["xy"][1].update(v=[26.0, 2.54]), True),
  ("HX711 holes (x2) 20.32 -> 19.5 both, still inside PCB", lambda d: [d["parts"]["hx711_sparkfun"]["holes"]["xy"][i].update(v=[x, 19.5]) for i, x in ((2, 2.54), (3, 27.94))], True),
  ("Pi 5 hole 61.5 -> 60", lambda d: d["parts"]["rpi5"]["holes"]["xy"][1].update(v=[60.0, 3.5]), True),
]
out = []
for name, f, want_fail in muts:
    d = copy.deepcopy(base); f(d)
    rc, fails, last = run(d)
    caught = rc != 0 or bool(fails)
    out.append({"mutation": name, "expect_fail": want_fail, "exit": rc, "fails": fails[:4], "summary": last, "ok": caught == want_fail})
    print(("ok  " if caught == want_fail else "BAD ") + f"{name}: exit {rc}; {last}; {fails[:2]}")
json.dump(out, open(os.path.join(os.path.dirname(__file__), "results-fit-mutation.json"), "w"), indent=2)
