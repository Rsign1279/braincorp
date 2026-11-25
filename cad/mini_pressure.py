#!/usr/bin/env python3
"""Pressure test for the mini demo cart (PROTOTYPE).
1. Re-runs every mini.py check with FIT_CLEAR -0.2 / 0 / +0.2 mm, for the TAL220B and the TAL220 bar.
2. Mutation tests: deliberately broken params that MUST make the checks FAIL (proves the checks bite).
Writes cad/stl/mini/pressure.json and prints a table.  Run: cad/.venv/bin/python cad/mini_pressure.py
"""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); PY = sys.executable

def run(env_extra):
    env = dict(os.environ, **env_extra)
    r = subprocess.run([PY, os.path.join(HERE, "mini.py"), "--check-only"], env=env, capture_output=True, text=True)
    try:
        d = json.loads(r.stdout.strip().splitlines()[-1])
    except Exception:
        return dict(summary=dict(passed=0, failed=-1), rows=[], error=r.stderr[-400:])
    return d

out = dict(sweeps=[], mutations=[])
print("== clearance sweep ==")
for lc in ("TAL220B", "TAL220"):
    for dlt in ("-0.2", "0", "+0.2"):
        d = run({"MINI_LOADCELL": lc, "MINI_CLEAR_DELTA": dlt})
        fails = [r["check"] for r in d["rows"] if r["result"] == "FAIL"]
        out["sweeps"].append(dict(loadcell=lc, clear_delta=dlt, fit_clear=d["summary"].get("fit_clear"), passed=d["summary"]["passed"], failed=d["summary"]["failed"], fails=fails))
        print(f"{lc:8s} FIT_CLEAR {d['summary'].get('fit_clear')}: {d['summary']['passed']} pass, {d['summary']['failed']} fail" + (("  -> " + "; ".join(fails)) if fails else ""))
MUT = [
    ("platforms touch (PLATFORM_GAP=0)", "PLATFORM_GAP=0.0"),
    ("deck too low for Pi + cooler air (TUB_H=28)", "TUB_H=28.0"),
    ("micro-USB window too small (CUT_MICROB=(11.0,9.0))", "CUT_MICROB=(11.0,9.0)"),
    ("USB-C window too small (CUT_USBC=(12.5,7.0))", "CUT_USBC=(12.5,7.0)"),
    ("ESP32 pedestal on the pin rows (ESP_PEDESTAL=(34.0,26.0))", "ESP_PEDESTAL=(34.0,26.0)"),
    ("stop gap bigger than bar-to-platform air (STOP_GAP=3.0)", "STOP_GAP=3.0"),
    ("bar touches deck (PEDESTAL_H=1.5)", "PEDESTAL_H=1.5"),
    ("tote jammed in seat (FIT_CLEAR -0.4)", None),
    ("totes collide (TOTE_RIM=(104.0,82.0))", "TOTE_RIM=(104.0,82.0)"),
    ("no ballast (BALLAST_WELLS=(3,2,0))", "BALLAST_WELLS=(3,2,0)"),
    ("Pi 5 datasheet value disagrees with electronics_fit.json (PI_L=86.0)", "PI_L=86.0"),
    ("bed too small (BED_XYZ=(180.0,180.0,180.0))", "BED_XYZ=(180.0,180.0,180.0)"),
]
print("== mutation tests (each must FAIL) ==")
ok_all = True
for name, ovr in MUT:
    env = {"MINI_OVERRIDE": ovr} if ovr else {"MINI_CLEAR_DELTA": "-0.4"}
    d = run(env)
    fails = [r["check"] for r in d["rows"] if r["result"] == "FAIL"]
    caught = d["summary"]["failed"] != 0
    ok_all &= caught
    out["mutations"].append(dict(mutation=name, caught=caught, failed_checks=fails[:6]))
    print(f"{'CAUGHT' if caught else 'MISSED'}  {name}: " + ("; ".join(fails[:3]) if fails else "no failure"))
sweep_ok = all(s["failed"] == 0 for s in out["sweeps"])
out["verdict"] = dict(sweep_all_pass=sweep_ok, all_mutations_caught=ok_all)
os.makedirs(os.path.join(HERE, "stl", "mini"), exist_ok=True)
json.dump(out, open(os.path.join(HERE, "stl", "mini", "pressure.json"), "w"), indent=1)
print("verdict:", out["verdict"])
sys.exit(0 if (sweep_ok and ok_all) else 1)
