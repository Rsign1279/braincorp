#!/usr/bin/env python3
"""Pressure-test cad/electronics_fit.json (stdlib only).

Lays the boards out in the proposed bay (layout A) and asserts:
  - every number is SOURCED (with a known source), DERIVED, ESTIMATE or DESIGN
  - no two boards (incl. their below/above-board envelopes) are closer than min_board_to_board
  - board-to-wall gaps, keep-out zones (wire bends, microSD) and heights are respected
  - every external port faces an OUTER wall, sits within max_port_recess of it, its cutout
    fits the wall with >= min_cutout_web of material to corners/lid/other holes
  - the bay prints on the bed; load-cell and hole patterns are self-consistent
Then REPORTS (never fails on) conflicts with Scout's cad/params.py and cad/stl/*.stl.

Run:  python3 cad/check_fit.py        exit 0 = all fit checks pass
"""
import json, math, os, struct, sys, importlib.util

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = json.load(open(os.path.join(HERE, "electronics_fit.json")))
FAIL, OK, WARN = [], [], []

def v(x):
    return x["v"] if isinstance(x, dict) and "st" in x else x

def check(cond, msg):
    (OK if cond else FAIL).append(msg)

# ------------------------------------------------------------ provenance
STATUSES = set(SPEC["status_legend"])
def walk(node, path):
    if isinstance(node, dict):
        if "st" in node and "v" in node:
            check(node["st"] in STATUSES, f"status valid: {path}")
            if node["st"] == "SOURCED":
                check(node.get("s") in SPEC["sources"], f"SOURCED value cites a known source: {path}")
            elif "s" in node:
                check(node["s"] in SPEC["sources"], f"cited source exists: {path}")
            return
        for k, x in node.items():
            walk(x, f"{path}.{k}")
    elif isinstance(node, list):
        for i, x in enumerate(node):
            walk(x, f"{path}[{i}]")
walk(SPEC["parts"], "parts"); walk(SPEC["rules"], "rules")

R = {k: v(x) for k, x in SPEC["rules"].items()}
P = SPEC["parts"]; LAY = SPEC["layout"]
BL, BW, BH = (v(LAY["bay"][k]) for k in ("L", "W", "H"))
EPS = 1e-6

check(R["bay_wall"] >= R["min_wall"], f"bay wall {R['bay_wall']} >= min wall {R['min_wall']}")
lo, hi = R["fit_clearance_per_side"]
check(0.2 - EPS <= lo <= hi <= 0.3 + EPS, "fit clearance per side within 0.2-0.3 mm")

# ------------------------------------------------------------ geometry helpers
def rot(pt, deg):
    x, y = pt; c = round(math.cos(math.radians(deg))); s = round(math.sin(math.radians(deg)))
    return (c * x - s * y, s * x + c * y)

def body_local(part):
    """(x0, y0, x1, y1) footprint in part-local coords, incl. ESP32 antenna overhang."""
    L, W = v(part["pcb"]["L"]), v(part["pcb"]["W"])
    return (0.0, 0.0, L, W + v(part.get("antenna_overhang", {"v": 0, "st": "DESIGN"})))

class Placed:
    def __init__(self, pl):
        self.id, self.rot = pl["id"], pl["rot"]
        self.part = P[pl["part"]]; self.z = pl["z_pcb"]
        bx0, by0, bx1, by1 = body_local(self.part)
        cs = [rot(p, self.rot) for p in ((bx0, by0), (bx1, by0), (bx0, by1), (bx1, by1))]
        self.dx = pl["x0"] - min(c[0] for c in cs); self.dy = pl["y0"] - min(c[1] for c in cs)
        self.rect = self.xr(bx0, by0, bx1, by1)
        pcb = self.part["pcb"]
        self.top = self.z + v(pcb["T"]) + v(self.part["above_pcb_max"])
    def xp(self, p):
        x, y = rot(p, self.rot); return (x + self.dx, y + self.dy)
    def xr(self, x0, y0, x1, y1):
        a, b = self.xp((x0, y0)), self.xp((x1, y1))
        return (min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]))
    def xd(self, d):
        return tuple(round(c) for c in rot(d, self.rot))
    def edge(self, e):
        """local edge -> (point fn(along), outward dir)"""
        L, W = v(self.part["pcb"]["L"]), v(self.part["pcb"]["W"])
        return {"-y": (lambda a: (a, 0.0), (0, -1)), "+y": (lambda a: (a, W), (0, 1)),
                "-x": (lambda a: (0.0, a), (-1, 0)), "+x": (lambda a: (L, a), (1, 0))}[e]

def gap(a, b):
    """clear distance between two axis-aligned rects (negative = overlap depth)."""
    gx = max(b[0] - a[2], a[0] - b[2]); gy = max(b[1] - a[3], a[1] - b[3])
    return max(gx, gy) if (gx > 0 or gy > 0) else max(gx, gy)

def overlaps(a, b):
    return a[0] < b[2] - EPS and b[0] < a[2] - EPS and a[1] < b[3] - EPS and b[1] < a[3] - EPS

WALLS = {(0, -1): "front", (1, 0): "right", (0, 1): "back", (-1, 0): "left"}
def wall_gap(r, d):
    return {(0, -1): r[1], (1, 0): BL - r[2], (0, 1): BW - r[3], (-1, 0): r[0]}[d]
WALL_LEN = {"front": BL, "back": BL, "left": BW, "right": BW}

placed = [Placed(pl) for pl in LAY["placements"]]

# ------------------------------------------------------------ boards in the bay
for b in placed:
    r = b.rect
    check(r[0] >= -EPS and r[1] >= -EPS and r[2] <= BL + EPS and r[3] <= BW + EPS, f"{b.id} inside bay {r}")
    for d in WALLS:
        g = wall_gap(r, d)
        check(g >= R["min_board_to_wall"] - EPS, f"{b.id} to {WALLS[d]} wall {g:.2f} >= {R['min_board_to_wall']}")
    check(b.top + R["min_top_clearance"] <= BH + EPS, f"{b.id} top {b.top:.1f} + {R['min_top_clearance']} <= bay H {BH}")
    check(b.z - v(b.part.get("below_pcb", {"v": 0, "st": "DESIGN"})) >= -EPS, f"{b.id} below-board envelope above the floor")

for i in range(len(placed)):
    for j in range(i + 1, len(placed)):
        a, c = placed[i], placed[j]
        g = gap(a.rect, c.rect)  # bodies are floor-to-top envelopes, so a 2D gap is conservative
        check(g >= R["min_board_to_board"] - EPS, f"{a.id} <-> {c.id} gap {g:.2f} >= {R['min_board_to_board']}")

# ------------------------------------------------------------ keep-out zones
keepouts = []
for b in placed:
    if "wire_bend_zone" in b.part:
        z = v(b.part["wire_bend_zone"]); L, W = v(b.part["pcb"]["L"]), v(b.part["pcb"]["W"])
        keepouts += [(b, "wire bend (load-cell side)", b.xr(-z, 0, 0, W)), (b, "wire bend (MCU side)", b.xr(L, 0, L + z, W))]
    for prt in b.part.get("ports", []):
        if not prt["external"]:
            f, d = b.edge(prt["edge"]); a = v(prt["along"]); w = v(prt["body_w"]) / 2
            p0 = f(a - w); p1 = f(a + w); zone = 5.0
            q0 = (p0[0] + d[0] * zone, p0[1] + d[1] * zone)
            keepouts.append((b, f"{prt['id']} access", b.xr(min(p0[0], q0[0], p1[0]), min(p0[1], q0[1], p1[1]),
                                                             max(p0[0], q0[0], p1[0]), max(p0[1], q0[1], p1[1]))))
for owner, name, r in keepouts:
    check(r[0] >= -EPS and r[1] >= -EPS and r[2] <= BL + EPS and r[3] <= BW + EPS, f"{owner.id} {name} zone inside bay")
    for b in placed:
        if b is not owner:
            check(not overlaps(r, b.rect), f"{owner.id} {name} zone clear of {b.id}")
for i in range(len(keepouts)):
    for j in range(i + 1, len(keepouts)):
        if keepouts[i][0] is not keepouts[j][0]:
            check(not overlaps(keepouts[i][2], keepouts[j][2]), f"{keepouts[i][0].id} {keepouts[i][1]} vs {keepouts[j][0].id} {keepouts[j][1]} zones disjoint")

# ------------------------------------------------------------ cutouts on outer walls
holes = {w: [] for w in WALL_LEN}   # wall -> [(name, a0, a1, z0, z1)]
groups = {}
for b in placed:
    for prt in b.part.get("ports", []):
        if not prt["external"]:
            WARN.append(f"{b.id}.{prt['id']} is INTERNAL (lid-off access only): {prt.get('note', '')}")
            continue
        f, d = b.edge(prt["edge"]); pt = b.xp(f(v(prt["along"]))); dg = b.xd(d)
        check(dg in WALLS, f"{b.id}.{prt['id']} faces a wall axis")
        wall = WALLS[dg]; g = wall_gap(b.rect, dg)
        check(g <= R["max_port_recess"] + EPS, f"{b.id}.{prt['id']} PCB edge {g:.2f} mm from {wall} wall (<= {R['max_port_recess']})")
        check(v(prt["protrude"]) <= g + R["bay_wall"] + EPS, f"{b.id}.{prt['id']} jack does not stick out past the {wall} wall face")
        along = pt[0] if wall in ("front", "back") else pt[1]
        zc = b.z + v(b.part["pcb"]["T"]) + v(prt["z_c"])
        cw, ch = v(prt["cutout_w"]), v(prt["cutout_h"])
        check(cw >= v(prt["body_w"]) + 2 * lo - EPS and ch >= v(prt["body_h"]) + 2 * lo - EPS, f"{b.id}.{prt['id']} cutout >= jack + 2x fit clearance")
        # If the jack face is recessed behind the outer wall, the plug body must pass through the cutout.
        jack_recess = g + R["bay_wall"] - v(prt["protrude"])
        if "plug_w" in prt and jack_recess > EPS:
            check(cw >= v(prt["plug_w"]) + 2 * lo - EPS and ch >= v(prt["plug_h"]) + 2 * lo - EPS,
                  f"{b.id}.{prt['id']} cutout >= plug overmold {v(prt['plug_w'])} x {v(prt['plug_h'])} + 2x fit clearance")
        key = (b.id, prt.get("merge_with") and "+".join(sorted([prt["id"], prt["merge_with"]])) or prt["id"])
        a0, a1, z0, z1 = along - cw / 2, along + cw / 2, zc - ch / 2, zc + ch / 2
        if key in groups:
            g0 = groups[key]; groups[key] = (wall, min(g0[1], a0), max(g0[2], a1), min(g0[3], z0), max(g0[4], z1))
        else:
            groups[key] = (wall, a0, a1, z0, z1)
        check(a0 - EPS <= along <= a1 + EPS and z0 - EPS <= zc <= z1 + EPS, f"{b.id}.{prt['id']} port axis inside its cutout")
for (bid, name), (wall, a0, a1, z0, z1) in groups.items():
    holes[wall].append((f"{bid}.{name}", a0, a1, z0, z1))
for pt in LAY["passthroughs"]:
    r = pt["d"] / 2; holes[pt["wall"]].append((pt["id"], pt["along"] - r, pt["along"] + r, pt["z_c"] - r, pt["z_c"] + r))
mw = R["min_cutout_web"]
for wall, hs in holes.items():
    for (n, a0, a1, z0, z1) in hs:
        check(a0 >= mw - EPS and a1 <= WALL_LEN[wall] - mw + EPS, f"{n}: {mw} mm web to the {wall} wall corners ({a0:.2f}..{a1:.2f} of {WALL_LEN[wall]})")
        check(z0 >= -EPS and z1 <= BH - mw + EPS, f"{n}: floor intact and {mw} mm web under the lid (z {z0:.2f}..{z1:.2f}, H {BH})")
    for i in range(len(hs)):
        for j in range(i + 1, len(hs)):
            A, B = hs[i], hs[j]
            ga = max(B[1] - A[2], A[1] - B[2]); gz = max(B[3] - A[4], A[3] - B[4])
            check(max(ga, gz) >= mw - EPS, f"{wall} wall: {A[0]} / {B[0]} web {max(ga, gz):.2f} >= {mw}")

# ------------------------------------------------------------ thermal
pi = next(b for b in placed if b.id == "pi"); cool = pi.part["cooler"]
cool_top = pi.z + v(pi.part["pcb"]["T"]) + v(cool["top_above_pcb"])
check(cool_top + v(cool["min_air_gap_above"]) <= BH + EPS, f"Active Cooler top {cool_top:.1f} + air gap {v(cool['min_air_gap_above'])} <= bay H {BH}")
check(v(cool["L"]) <= v(pi.part["pcb"]["L"]) and v(cool["W"]) <= v(pi.part["pcb"]["W"]), "cooler footprint within the Pi PCB")
vx, vy = LAY["lid_vent"]["x"], LAY["lid_vent"]["y"]
check(0 <= vx[0] < vx[1] <= BL and 0 <= vy[0] < vy[1] <= BW, "lid vent inside the bay")
check((vx[1] - vx[0]) * (vy[1] - vy[0]) >= v(cool["fan_size"]) ** 2, "lid vent area >= fan area")
check(vx[0] <= pi.rect[0] + EPS and vy[0] <= pi.rect[1] + EPS and vx[1] >= pi.rect[0] + v(cool["L"]) - EPS and vy[1] >= pi.rect[3] - EPS,
      "lid vent spans the cooler's possible footprint over the Pi (ports excluded)")

# ------------------------------------------------------------ print bed + self-consistency
w2 = 2 * R["bay_wall"]; ext = (BL + w2, BW + w2, BH + R["bay_floor"] + R["bay_lid"])
bed = R["print_bed"]
check(ext[0] <= bed[0] and ext[1] <= bed[1] and ext[2] <= bed[2], f"bay exterior {ext} fits print bed {bed}")
for name, part in (("rpi5", P["rpi5"]), ("hx711", P["hx711_sparkfun"])):
    L, W = v(part["pcb"]["L"]), v(part["pcb"]["W"]); d = v(part["holes"]["d"])
    for hxy in part["holes"]["xy"]:
        x, y = v(hxy); check(d / 2 < x < L - d / 2 and d / 2 < y < W - d / 2, f"{name} hole {x},{y} inside PCB")
ph = [v(h) for h in P["rpi5"]["holes"]["xy"]]
check(abs((ph[1][0] - ph[0][0]) - 58) < EPS and abs((ph[2][1] - ph[0][1]) - 49) < EPS, "Pi 5 hole pattern 58 x 49")
hh = [v(h) for h in P["hx711_sparkfun"]["holes"]["xy"]]
check(abs((hh[1][0] - hh[0][0]) - 25.40) < EPS and abs((hh[3][0] - hh[2][0]) - 25.40) < EPS
      and abs((hh[2][1] - hh[0][1]) - 17.78) < EPS and abs((hh[3][1] - hh[1][1]) - 17.78) < EPS,
      "HX711 hole pattern 25.40 x 17.78")
check(v(P["rpi5"]["holes"]["pad_keepout_d"]) <= 6.0 + EPS, "Pi standoff OD <= 6 mm pad")
esp = P["esp32_devkitc_v4"]["pin_rows"]
check(abs(v(esp["pitch"]) * v(esp["pins_per_row"]) - v(P["esp32_devkitc_v4"]["pcb"]["W"])) < 0.01, "DevKitC 19 x 2.54 = 48.26 PCB length")
LC = P["load_cells"]; t = LC["TAL220"]; tb = LC["TAL220B"]
h0, h1 = v(t["holes_from_each_end"]); check(abs(h1 - h0 - v(t["hole_cc"])) < EPS, "TAL220 hole c-c 15")
gz = v(t["gauge_zone_from_cable_end"]); check(gz[0] == h1 and gz[1] == v(t["L"]) - h1 and gz[1] > gz[0], "TAL220 gauge zone between inner holes")
check(abs(2 * v(tb["holes_from_each_end"])[0] + v(tb["hole_cc"]) - v(tb["L"])) < EPS, "TAL220B 7.5 + 40 + 7.5 = 55")
check(v(LC["mounting"]["min_flex_gap"]) > 0, "flex gap defined")

# ------------------------------------------------------------ report: Scout's geometry (never fails)
def _concept_src():
    path = os.path.join(HERE, "concept.py")
    try:
        return open(path, encoding="utf-8").read()
    except OSError:
        return ""

def _esp32_support_edge_inset(eW, src):
    """Distance from each long ESP32 edge to the support centre, from concept.py.

    Current concept.py sits the board on a central pedestal of width
    CONCEPT_STANDOFF[0] (box from cy - pw/2 to cy + pw/2), so the support
    centre is the board centre and the inset is eW/2. Older concept.py used
    corner cylinders at bw/2 - 2.5; that 2.5 was hardcoded there, not a param.
    """
    if "cy - pw / 2" in src and "cy + pw / 2" in src:
        return eW / 2.0
    return 2.5

def _pi_is_loose_prop(pm, src):
    """True when the Pi 5 is only in the desk-prop group (CONCEPT_PROPS_X)."""
    if not hasattr(pm, "CONCEPT_PROPS_X"):
        return False
    if not src:
        return True  # param exists; concept.py unreadable — keep the conflict
    return "def props(" in src and "raspberry_pi_5" in src

def _ebox_pi_port_params(pm):
    """Enclosure params that would mean a Pi bay or Pi ports exist.

    Today's CONCEPT_EBOX_* set is L, W, H, WALL, USB_D. USB_D is the single
    ESP32→Pi cable exit, not a Pi port in the box. No Pi-bay, vent, or
    microSD param exists, so this is empty unless someone adds one.
    """
    found = []
    for n in dir(pm):
        if not n.startswith("CONCEPT_EBOX_"):
            continue
        tail = n[len("CONCEPT_EBOX_"):]
        if any(s in tail for s in ("PI", "VENT", "MICROSD", "HDMI", "ETHERNET", "USBC", "USB_A", "USB_C")):
            found.append(n)
    return found

def scout_conflicts(pm, warn=None, ok=None):
    """Report-only conflicts with Scout's params/concept. May append to warn/ok."""
    out = []
    if pm is None:
        return out
    if warn is None: warn = WARN
    if ok is None: ok = OK
    src = _concept_src()
    hx = P["hx711_sparkfun"]; e = P["esp32_devkitc_v4"]
    eL, eW = pm.CONCEPT_ESP32_BOARD; od, hole, sh = pm.CONCEPT_STANDOFF
    true_len = v(e["pcb"]["W"]) + v(e["antenna_overhang"])
    if abs(eL - v(e["pcb"]["W"])) > 0.5:
        out.append(f"CONCEPT_ESP32_BOARD length {eL} treats the {v(e['antenna_overhang'])} mm antenna overhang as PCB (PCB = {v(e['pcb']['W'])}, overall {true_len:.2f}); width {eW} vs 27.94 OK")
    pin_inset = (v(e["pcb"]["L"]) - v(e["pin_rows"]["row_spacing"])) / 2
    pin_clear = v(e["pin_rows"]["pitch"]) / 2
    edge_inset = _esp32_support_edge_inset(eW, src)
    if abs(edge_inset - pin_inset) < od / 2 + pin_clear:
        clear = v(e["pin_rows"]["clear_between_rows"])
        out.append(f"concept.py puts a {od} mm ESP32 support {edge_inset:.2f} mm in from the long edges, within od/2+{pin_clear:g} of the pin rows (pins {pin_inset:g} mm in, full length) -> use a central pedestal no wider than {clear} mm")
    if sh < v(e["below_pcb"]):
        out.append(f"ESP32 standoff height {sh} mm < {v(e['below_pcb'])} mm needed for pins-down + Dupont jumpers (ESTIMATE)")
    hL, hW = pm.CONCEPT_HX711_BOARD
    if (hL, hW) != (v(hx["pcb"]["L"]), v(hx["pcb"]["W"])):
        sp = [(round(hL / 2 - 2.5, 2), round(hW / 2 - 2.5, 2))]
        sf = [(round(v(hx["pcb"]["L"]) / 2 - 2.54, 2), round(v(hx["pcb"]["W"]) / 2 - 2.54, 2))]
        out.append(f"CONCEPT_HX711_BOARD {hL} x {hW} (generic, ESTIMATE) vs SparkFun SEN-13879 (WIRING.md) 30.48 x 22.86; standoffs at +-{sp[0]} vs SparkFun holes at +-{sf[0]} from centre -> holes will not line up")
    if hole < v(hx["holes"]["d"]) - 1.0:
        out.append(f"standoff screw hole {hole} mm (M2.5 self-tap) vs SparkFun HX711 hole {v(hx['holes']['d'])} mm (M3) -- fine for M2.5 pilot only if the boss lines up")
    if abs(pm.CABLE_OD - v(LC["mounting"]["bundle_od"])) > 1.0:
        out.append(f"CABLE_OD {pm.CABLE_OD} (ESTIMATE) vs 4 x d0.8 wires ~{v(LC['mounting']['bundle_od'])} mm (ESTIMATE): strain-relief clip squeeze {pm.CLIP_SQUEEZE} mm will not grip a bare 4-wire lead")
    if pm.CONCEPT_EBOX_USB_D < math.hypot(10.6, 8.5):
        out.append(f"enclosure USB exit d{pm.CONCEPT_EBOX_USB_D} round hole: a micro-B plug overmold (USB-IF max 10.6 x 8.5) may not pass (diagonal ~{math.hypot(10.6, 8.5):.1f}); or route the cable before fitting the plug")
    iL = pm.CONCEPT_EBOX_L - 2 * pm.CONCEPT_EBOX_WALL; iW = pm.CONCEPT_EBOX_W - 2 * pm.CONCEPT_EBOX_WALL; iH = pm.CONCEPT_EBOX_H - pm.CONCEPT_EBOX_WALL
    if iL >= BL and iW >= BW and iH >= BH:
        warn.append(f"Scout's enclosure interior {iL} x {iW} x {iH} can hold this bay's contents ({BL} x {BW} x {BH})")
    # No CONCEPT_EBOX_* param defines a Pi bay or Pi ports; the Pi 5 lives in
    # concept.py props() at CONCEPT_PROPS_X. Keep the conflict until one of those changes.
    if _pi_is_loose_prop(pm, src) and not _ebox_pi_port_params(pm):
        out.append("concept rig has the Pi 5 as a loose PROP (concept_props at CONCEPT_PROPS_X), not in the electronics enclosure; enclosure has ONE side hole (CONCEPT_EBOX_USB_D) and no param for a Pi bay, Pi ports, vents or microSD access")
    fg = pm.FLEX_GAP
    if fg < v(LC["mounting"]["min_flex_gap"]):
        out.append(f"FLEX_GAP {fg} < min {v(LC['mounting']['min_flex_gap'])}")
    else:
        ok.append(f"Scout FLEX_GAP {fg} >= min flex gap {v(LC['mounting']['min_flex_gap'])}")
    for k in ("TAL220", "TAL220B"):
        c = pm.LOADCELLS[k]
        if (c["L"], c["W"], c["H"]) != (v(LC[k]["L"]), v(LC[k]["W"]), v(LC[k]["H"])):
            out.append(f"{k} bar size differs from datasheet")
        else:
            ok.append(f"Scout {k} bar {c['L']} x {c['W']} x {c['H']} matches datasheet")
    if pm.LOADCELLS["TAL220"]["cable_len"] != 220.0:
        warn.append(f"TAL220 lead length: params {pm.LOADCELLS['TAL220']['cable_len']} (SparkFun page) vs datasheet 220 -- plan routing for 220")
    return out

def _conflict_flags(pm):
    cs = scout_conflicts(pm, warn=[], ok=[])
    return any("pin rows" in c for c in cs), any("loose PROP" in c for c in cs)

def run_conflict_mutations(pm):
    """Flipping the params that gate the two geometry conflicts must flip them."""
    mut_ok, mut_fail = [], []
    saved_standoff = pm.CONCEPT_STANDOFF
    saved_props = getattr(pm, "CONCEPT_PROPS_X", None)
    had_props = hasattr(pm, "CONCEPT_PROPS_X")
    had_vent = hasattr(pm, "CONCEPT_EBOX_VENT")
    saved_vent = getattr(pm, "CONCEPT_EBOX_VENT", None)
    try:
        has_pins, has_pi = _conflict_flags(pm)
        (mut_ok if not has_pins else mut_fail).append(
            "baseline: central pedestal (CONCEPT_STANDOFF width between the pin rows) clears the pin-row conflict"
            if not has_pins else
            "baseline: ESP32 pin-row conflict should be clear with the central pedestal")
        (mut_ok if has_pi else mut_fail).append(
            "baseline: Pi-as-prop conflict present (CONCEPT_PROPS_X set, no enclosure Pi-bay param)"
            if has_pi else
            "baseline: Pi-as-prop conflict should still be reported (no Pi-bay param)")
        hole_h, sh = saved_standoff[1], saved_standoff[2]
        pm.CONCEPT_STANDOFF = (24.0, hole_h, sh)
        has_pins_w, _ = _conflict_flags(pm)
        (mut_ok if has_pins_w else mut_fail).append("mutation: CONCEPT_STANDOFF width 16->24 raises the pin-row conflict")
        pm.CONCEPT_STANDOFF = saved_standoff
        has_pins_r, _ = _conflict_flags(pm)
        (mut_ok if not has_pins_r else mut_fail).append("mutation: restoring CONCEPT_STANDOFF width 16 clears the pin-row conflict")
        if had_props:
            delattr(pm, "CONCEPT_PROPS_X")
        _, has_pi_d = _conflict_flags(pm)
        (mut_ok if not has_pi_d else mut_fail).append("mutation: deleting CONCEPT_PROPS_X clears the Pi-as-prop conflict")
        pm.CONCEPT_PROPS_X = saved_props
        _, has_pi_r = _conflict_flags(pm)
        (mut_ok if has_pi_r else mut_fail).append("mutation: restoring CONCEPT_PROPS_X raises the Pi-as-prop conflict")
        pm.CONCEPT_EBOX_VENT = 20.0
        _, has_pi_v = _conflict_flags(pm)
        (mut_ok if not has_pi_v else mut_fail).append("mutation: adding CONCEPT_EBOX_VENT (a Pi-bay/vent param) clears the Pi-as-prop conflict")
        delattr(pm, "CONCEPT_EBOX_VENT")
        _, has_pi_n = _conflict_flags(pm)
        (mut_ok if has_pi_n else mut_fail).append("mutation: removing CONCEPT_EBOX_VENT raises the Pi-as-prop conflict again")
    finally:
        pm.CONCEPT_STANDOFF = saved_standoff
        if had_props:
            pm.CONCEPT_PROPS_X = saved_props
        elif hasattr(pm, "CONCEPT_PROPS_X"):
            delattr(pm, "CONCEPT_PROPS_X")
        if had_vent:
            pm.CONCEPT_EBOX_VENT = saved_vent
        elif hasattr(pm, "CONCEPT_EBOX_VENT"):
            delattr(pm, "CONCEPT_EBOX_VENT")
    return mut_ok, mut_fail

conflicts = []
try:
    spec = importlib.util.spec_from_file_location("params", os.path.join(HERE, "params.py"))
    pm = importlib.util.module_from_spec(spec); spec.loader.exec_module(pm)
except Exception as e:  # params.py missing or broken: report only
    pm = None; conflicts.append(f"could not import cad/params.py ({e})")
if pm:
    conflicts.extend(scout_conflicts(pm))
MUT_OK, MUT_FAIL = ([], []) if not pm else run_conflict_mutations(pm)

def stl_bbox(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:5] == b"solid" and b"facet" in data[:400]:
        pts = [tuple(map(float, l.split()[1:4])) for l in data.decode(errors="ignore").splitlines() if l.strip().startswith("vertex")]
    else:
        n = struct.unpack("<I", data[80:84])[0]; pts = []
        for i in range(n):
            o = 84 + i * 50 + 12
            vals = struct.unpack("<9f", data[o:o + 36]); pts += [vals[0:3], vals[3:6], vals[6:9]]
    return [round(max(p[k] for p in pts) - min(p[k] for p in pts), 1) for k in range(3)]
enc = os.path.join(HERE, "stl", "concept_electronics_enclosure_PLACEHOLDER.stl")
if os.path.exists(enc):
    WARN.append(f"Scout's current enclosure STL bbox = {stl_bbox(enc)} mm (concept, PLACEHOLDER) -- no Pi 5 bay in it")

# ------------------------------------------------------------ report
used = [b.rect for b in placed] + [k[2] for k in keepouts]
print(f"layout: {LAY['name']}")
print(f"bay interior {BL} x {BW} x {BH} mm; exterior {ext[0]} x {ext[1]} x {ext[2]} mm (walls {R['bay_wall']}, floor {R['bay_floor']}, lid {R['bay_lid']})")
for b in placed:
    print(f"  {b.id:9s} rot {b.rot:3d}  X {b.rect[0]:7.2f}..{b.rect[2]:7.2f}  Y {b.rect[1]:6.2f}..{b.rect[3]:6.2f}  PCB z {b.z:4.1f}  top {b.top:4.1f}")
for wall, hs in holes.items():
    for (n, a0, a1, z0, z1) in hs:
        print(f"  cutout {wall:5s} {n:32s} along {a0:6.2f}..{a1:6.2f}  z {z0:5.2f}..{z1:5.2f}")
for w in WARN: print("NOTE:", w)
for c in conflicts: print("CONFLICT (report only, Scout's files not edited):", c)
for f in FAIL: print("FAIL:", f)
print(f"{len(OK)} checks passed, {len(FAIL)} failed, {len(conflicts)} conflicts reported")
for m in MUT_OK: print("MUT OK:", m)
for m in MUT_FAIL: print("MUT FAIL:", m)
if MUT_OK or MUT_FAIL:
    print(f"{len(MUT_OK)} conflict-mutation checks passed, {len(MUT_FAIL)} failed")
sys.exit(1 if FAIL or MUT_FAIL else 0)
