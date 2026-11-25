#!/usr/bin/env python3
"""StockTrace MINI DEMO CART -- PROTOTYPE.  Build: ./cad/build_mini.sh

Desk-size printable cart that holds the real electronics (full size; only the cart is small):
Raspberry Pi 5 + Active Cooler, ESP32-DevKitC V4, 2x SparkFun HX711, 2x TAL220B (or TAL220) bar
load cells for slots S1 (left) / S2 (right), 2x 5 mm slot LEDs, mini totes T01/T02 with coin ballast,
4 wheels, a push handle and bay QR stands.

Frame: x = cart length (S1 left/-x, S2 right/+x), y = depth (front/aisle = -y), z = up, table z = 0.
The electronics bay is Pulse's layout A (cad/electronics_fit.json, read-only), placed so its
'right' wall is the tub's right wall and its 'front' wall the tub's front wall.

Outputs: cad/stl/mini/*.stl (print orientation), cad/stl/mini/manifest.json,
         cad/previews/mini/*.png, cad/stl/mini/checks.json
Flags:   --check-only   build geometry + run checks, write checks JSON to stdout (no STL/PNG)
"""
import json, math, os, sys, glob, subprocess
import numpy as np
import trimesh
from trimesh.transformations import rotation_matrix, translation_matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import params_mini as p

SEC = 48
E = 0.01
CN = 0.4          # nominal clearance used for outer sizes (so the cart size does not move in the pressure test)
cell = p.LOADCELLS[p.LOADCELL]

# ------------------------------------------------------------------ primitives
def box(x0, x1, y0, y1, z0, z1):
    m = trimesh.creation.box(extents=(x1 - x0, y1 - y0, z1 - z0))
    m.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); return m

def boxa(a):  # (x0,x1,y0,y1,z0,z1)
    return box(*a)

def cyl(d, a0, a1, axis="z", c=(0.0, 0.0, 0.0), sections=SEC):
    m = trimesh.creation.cylinder(radius=d / 2, height=a1 - a0, sections=sections)
    if axis == "x": m.apply_transform(rotation_matrix(math.pi / 2, (0, 1, 0)))
    if axis == "y": m.apply_transform(rotation_matrix(math.pi / 2, (1, 0, 0)))
    ctr = list(c); ctr["xyz".index(axis)] = (a0 + a1) / 2
    m.apply_translation(ctr); return m

def hull(pts): return trimesh.convex.convex_hull(np.array(pts, dtype=float))

def frustum_rect(bl, bw, rl, rw, z0, z1, cx=0.0, cy=0.0):
    return hull([(cx + sx * bl / 2, cy + sy * bw / 2, z0) for sx in (-1, 1) for sy in (-1, 1)] +
                [(cx + sx * rl / 2, cy + sy * rw / 2, z1) for sx in (-1, 1) for sy in (-1, 1)])

def U(*ms):
    ms = [m for m in ms if m is not None and len(m.faces)]
    return ms[0] if len(ms) == 1 else trimesh.boolean.union(ms, engine="manifold")
def D(a, cutters):
    cutters = [c for c in cutters if c is not None and len(c.faces)]
    return a if not cutters else trimesh.boolean.difference([a] + cutters, engine="manifold")
def I(a, b): return trimesh.boolean.intersection([a, b], engine="manifold")
def T(m, mat): m = m.copy(); m.apply_transform(mat); return m
def mv(m, x=0, y=0, z=0): return T(m, translation_matrix((x, y, z)))

def window(axis, n0, n1, u, w, z0, z1):
    """Through-window in a wall whose normal is `axis` ('x' or 'y'), spanning n0..n1 across the wall.
    Rectangle (centre u along the wall, width w, z0..z1) plus 45-deg shoulders up to ROOF_RISE."""
    s = min(w / 2, p.ROOF_RISE)
    prof = [(u - w / 2, z0), (u + w / 2, z0), (u + w / 2, z1), (u + w / 2 - s, z1 + s), (u - w / 2 + s, z1 + s), (u - w / 2, z1)]
    pts = []
    for n in (n0, n1):
        for (uu, zz) in prof:
            pts.append((n, uu, zz) if axis == "x" else (uu, n, zz))
    return hull(pts)

def pad_x(x_face, dirx, y, z, od, length):
    """Horizontal boss along x from a wall face (dirx = +1 / -1), with a 45-deg support wedge below."""
    c = cyl(od, min(x_face, x_face + dirx * length), max(x_face, x_face + dirx * length), "x", (0, y, z))
    wedge = hull([(x_face, y + s * od * 0.35, zz) for s in (-1, 1) for zz in (z, z - length)] +
                 [(x_face + dirx * length, y + s * od * 0.35, z) for s in (-1, 1)])
    return U(c, wedge)

def pad_y(y_face, diry, x, z, od, length):
    c = cyl(od, min(y_face, y_face + diry * length), max(y_face, y_face + diry * length), "y", (x, 0, z))
    wedge = hull([(x + s * od * 0.35, y_face, zz) for s in (-1, 1) for zz in (z, z - length)] +
                 [(x + s * od * 0.35, y_face + diry * length, z) for s in (-1, 1)])
    return U(c, wedge)

GLYPHS = {  # 5x7 pixel font, top row first
    "S": [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    "T": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
    "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
    "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
}

def pixel_text(text, px, u_c, v_c, w0, w1, plane="xz"):
    """Pixel letters, centre (u_c, v_c); plane 'xz' -> u=x, v=z, w=y ; 'xy' -> u=x, v=y, w=z."""
    wd = len(text) * 5 * px + (len(text) - 1) * px
    u0 = u_c - wd / 2; v_top = v_c + 3.5 * px; cells = []
    for k, ch in enumerate(text):
        for r, row in enumerate(GLYPHS[ch]):
            for c, on in enumerate(row):
                if on == "#":
                    uu = u0 + k * 6 * px + c * px; vv = v_top - (r + 1) * px
                    if plane == "xz":
                        cells.append(box(uu - E, uu + px + E, w0, w1, vv - E, vv + px + E))
                    else:
                        cells.append(box(uu - E, uu + px + E, vv - E, vv + px + E, w0, w1))
    return U(*cells)

# ------------------------------------------------------------------ electronics_fit.json (Pulse)
FIT = json.load(open(os.path.join(HERE, "electronics_fit.json")))
def jv(x): return x["v"] if isinstance(x, dict) and "v" in x else x
LAY = FIT["layout"]; PARTS = FIT["parts"]
BAY = tuple(jv(LAY["bay"][k]) for k in ("L", "W", "H"))
PL = {pl["id"]: pl for pl in LAY["placements"]}

def placed(pid):
    """Returns (part, fn) where fn(lx, ly) -> bay (X, Y), using check_fit.py's convention."""
    pl = PL[pid]; part = PARTS[pl["part"]]
    L, W = jv(part["pcb"]["L"]), jv(part["pcb"]["W"]); W2 = W + jv(part.get("antenna_overhang", 0))
    def rot(x, y):
        c = round(math.cos(math.radians(pl["rot"]))); s = round(math.sin(math.radians(pl["rot"])))
        return (c * x - s * y, s * x + c * y)
    cs = [rot(x, y) for x, y in ((0, 0), (L, 0), (0, W2), (L, W2))]
    dx = pl["x0"] - min(c[0] for c in cs); dy = pl["y0"] - min(c[1] for c in cs)
    return part, pl, (lambda x, y: (rot(x, y)[0] + dx, rot(x, y)[1] + dy))

def rect_local(fn, x0, y0, x1, y1):
    a, b = fn(x0, y0), fn(x1, y1)
    return (min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1]))

# ------------------------------------------------------------------ derived cart geometry
PLATE_L = p.TOTE_BASE[0] + 2 * CN + 2 * p.LIP_WALL + 2 * p.PLATE_MARGIN
PLATE_W = p.TOTE_BASE[1] + 2 * CN + 2 * p.LIP_WALL + 2 * p.PLATE_MARGIN
XC = PLATE_L / 2 + p.PLATFORM_GAP / 2
L = 2 * (XC + PLATE_L / 2 + p.EDGE)
W = p.FRONT_STRIP + PLATE_W + p.REAR_STRIP
YC = -W / 2 + p.FRONT_STRIP + PLATE_W / 2
Z0 = p.GROUND_CLEAR; ZF = Z0 + p.FLOOR; ZT = Z0 + p.TUB_H; ZD = ZT + p.DECK_T
FX0 = L / 2 - p.WALL - BAY[0]; FY0 = -W / 2 + p.WALL       # bay frame origin in cart xy
def bay2cart(X, Y, Z=0.0): return (X + FX0, Y + FY0, Z + ZF)
INNER_H = p.TUB_H - p.FLOOR
LED_Y = -W / 2 + p.FRONT_STRIP / 2
SLOTS = (("S1", -1), ("S2", 1))
BLK = min(p.BLOCK_LEN, max(cell["holes"]) + 5.0)              # block covers the end holes, stops before the gauge zone
BAR_Z0 = ZD + p.PEDESTAL_H - p.CHANNEL_DEPTH; BAR_Z1 = BAR_Z0 + cell["H"]
PLATE_Z0 = BAR_Z1 - p.CHANNEL_DEPTH + p.SPACER_H
FREE_DK, FREE_K = p.CAP_HEAD[cell["free_thread"]]
CB_D, CB_DEPTH = FREE_DK + 1.0, FREE_K + 0.5
PLATE_T = max(p.PLATE_T_MIN, CB_DEPTH + 1.5)
PLATE_Z1 = PLATE_Z0 + PLATE_T
SEAT = (p.TOTE_BASE[0] + 2 * p.FIT_CLEAR, p.TOTE_BASE[1] + 2 * p.FIT_CLEAR)
WELL_D = p.COIN[0] + 2 * p.WELL_CLEAR
WELL_DEPTH = p.BALLAST_WELLS[2] * p.COIN[1] + 0.3
TOTE_FLOOR = WELL_DEPTH + 1.2
INSERT_HOLE = p.INSERT_M3_HOLE + p.INSERT_HOLE_COMP
AXLE_Z = p.WHEEL_D / 2
WHEEL_X = L / 2 - p.WHEEL_INSET
HANDLE_SCREW_Z = Z0 + p.TUB_H / 2

def bar_x(sgn):
    xc = sgn * XC
    return xc, xc - sgn * cell["L"] / 2, xc + sgn * cell["L"] / 2   # centre, cable (fixed) end, free end

def lead_hole_xy(sgn):
    _, xcab, _ = bar_x(sgn)
    return (xcab - sgn * (p.LEAD_HOLE / 2 + 3.0), YC)

# ------------------------------------------------------------------ deck screw bosses
def boss_positions():
    bi = p.BOSS_INSET
    pts = [(sx * (L / 2 - bi), sy * (W / 2 - bi)) for sx in (-1, 1) for sy in (-1, 1)]
    pts += [(p.MID_BOSS_X, sy * (W / 2 - bi)) for sy in (-1, 1)]
    return pts

def board_rects_cart(grow=1.0):
    """Floor-to-top footprint of every board (cart xy) for placing bosses."""
    out = []
    for pid in PL:
        part, pl, fn = placed(pid)
        Lp, Wp = jv(part["pcb"]["L"]), jv(part["pcb"]["W"]) + jv(part.get("antenna_overhang", 0))
        x0, x1, y0, y1 = rect_local(fn, 0, 0, Lp, Wp)
        if pid == "pi": x1 += 3.0     # port overhang
        out.append((x0 + FX0 - grow, x1 + FX0 + grow, y0 + FY0 - grow, y1 + FY0 + grow))
    return out

def boss_is_hanging(x, y):
    r = p.INSERT_BOSS_OD / 2
    return any(x + r > a[0] and x - r < a[1] and y + r > a[2] and y - r < a[3] for a in board_rects_cart())

# ------------------------------------------------------------------ parts
def tub():
    w = p.WALL
    outer = box(-L / 2, L / 2, -W / 2, W / 2, Z0, ZT)
    inner = box(-L / 2 + w, L / 2 - w, -W / 2 + w, W / 2 - w, ZF, ZT + 1)
    body = D(outer, [inner])
    adds, cuts = [], []
    # deck screw bosses (hanging + 45 deg cone where a board sits under the corner)
    od = p.INSERT_BOSS_OD; hang_len = p.INSERT_M3_DEPTH + 0.3
    for (x, y) in boss_positions():
        if boss_is_hanging(x, y):
            zb = ZT - hang_len
            adds += [cyl(od, zb, ZT, "z", (x, y, 0)), hull([(x + od / 2 * math.cos(t), y + od / 2 * math.sin(t), zb) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)] + [(x, y, zb - od / 2)])]
        else:
            adds.append(cyl(od, ZF - E, ZT, "z", (x, y, 0)))
        cuts.append(cyl(INSERT_HOLE, ZT - p.INSERT_M3_DEPTH, ZT + 1, "z", (x, y, 0)))
    # Pi 5 standoffs (M2.5 self-tap)
    part, pl, fn = placed("pi")
    for h in part["holes"]["xy"]:
        X, Y = fn(*jv(h)); x, y, _ = bay2cart(X, Y)
        adds += [cyl(p.PI_PAD_D, ZF - E, ZF + pl["z_pcb"], "z", (x, y, 0)),
                 hull([(x + 4.5 * math.cos(t), y + 4.5 * math.sin(t), ZF - E) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)] +
                      [(x + 3.0 * math.cos(t), y + 3.0 * math.sin(t), ZF + 1.5) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)])]
        cuts.append(cyl(p.SELF_TAP_M25, ZF + 0.6 - p.FLOOR + 1.0, ZF + pl["z_pcb"] + 1, "z", (x, y, 0)))
    # HX711 standoffs (M3 self-tap) at the SparkFun holes
    for hid in ("hx711_S1", "hx711_S2"):
        part, pl, fn = placed(hid)
        for h in part["holes"]["xy"]:
            X, Y = fn(*jv(h)); x, y, _ = bay2cart(X, Y)
            adds.append(cyl(5.0, ZF - E, ZF + pl["z_pcb"], "z", (x, y, 0)))   # <= 2 x 2.54 so it stays inside the PCB outline
            cuts.append(cyl(p.HX_PILOT, ZF - 1.0, ZF + pl["z_pcb"] + 1, "z", (x, y, 0)))
    # ESP32 central pedestal (between the pin rows)
    part, pl, fn = placed("esp32")
    ex0, ex1, ey0, ey1 = rect_local(fn, 0, 0, jv(part["pcb"]["L"]), jv(part["pcb"]["W"]))   # PCB only
    cxp, cyp = (ex0 + ex1) / 2 + FX0, (ey0 + ey1) / 2 + FY0
    plen, pw = p.ESP_PEDESTAL
    adds.append(box(cxp - plen / 2, cxp + plen / 2, cyp - pw / 2, cyp + pw / 2, ZF - E, ZF + pl["z_pcb"]))
    # zip-tie anchors on the floor: one per load-cell lead drop, one for the LED harness
    zw, zh = p.ZIP_SLOT
    anchors = []
    for name, sgn in SLOTS:
        hx, hy = lead_hole_xy(sgn); anchors.append((hx, hy + 8.0))
    anchors.append((-55.0, -40.0))
    for (ax, ay) in anchors:
        adds.append(box(ax - 4, ax + 4, ay - 4, ay + 4, ZF - E, ZF + 5))
        cuts.append(box(ax - 5, ax + 5, ay - zw / 2, ay + zw / 2, ZF + 1.2, ZF + 1.2 + zh))
    # wheel axle bosses on the front/back outer walls (M3 insert from outside)
    ab_od, ab_len = p.AXLE_BOSS
    for sx in (-1, 1):
        for sy in (-1, 1):
            yf = sy * W / 2
            adds.append(pad_y(yf - sy * E, sy, sx * WHEEL_X, AXLE_Z, ab_od, ab_len + E))
            cuts.append(cyl(INSERT_HOLE, min(yf + sy * ab_len, yf + sy * (ab_len - p.INSERT_M3_DEPTH)),
                            max(yf + sy * ab_len, yf + sy * (ab_len - p.INSERT_M3_DEPTH)) + 0, "y", (sx * WHEEL_X, 0, AXLE_Z)))
            cuts[-1] = cyl(INSERT_HOLE, *sorted((yf + sy * (ab_len + 1), yf + sy * (ab_len - p.INSERT_M3_DEPTH))), "y", (sx * WHEEL_X, 0, AXLE_Z))
    # handle pads inside the LEFT end wall (M3 insert from outside)
    xl = -L / 2 + p.WALL
    for sy in (-1, 1):
        adds.append(pad_x(xl - E, 1, sy * p.HANDLE_SCREW_Y, HANDLE_SCREW_Z, p.INSERT_BOSS_OD, 5.0 + E))
        cuts.append(cyl(INSERT_HOLE, -L / 2 - 1, -L / 2 + p.INSERT_M3_DEPTH, "x", (0, sy * p.HANDLE_SCREW_Y, HANDLE_SCREW_Z)))
    # wall windows: Pi + ESP32 ports (plug-body sized), from electronics_fit.json positions
    cuts += [w_ for (_, w_, _) in port_windows()]
    # floor vents under the Pi (between standoffs)
    part, pl, fn = placed("pi")
    px0, px1, py0, py1 = rect_local(fn, 0, 0, 85, 56)
    vw, vp = p.VENT
    for X in np.arange(px0 + 12, px1 - 12, vp):
        x = X + FX0
        cuts.append(box(x - vw / 2, x + vw / 2, py0 + FY0 + 10, py1 + FY0 - 10, Z0 - 1, ZF + 1))
    return D(U(body, *adds), cuts)

def port_windows():
    """(name, cutter mesh, info) for every external port; sizes = plug body + clearance (params_mini)."""
    out = []
    w = p.WALL
    part, pl, fn = placed("pi"); zpcb_top = pl["z_pcb"] + jv(part["pcb"]["T"])
    ports = {pr["id"]: pr for pr in part["ports"]}
    # front wall: USB-C + 2 micro-HDMI merged into one slot (webs between them would be < 1.2 mm)
    zc_c = zpcb_top + jv(ports["usbc_power"]["z_c"])
    xs = []
    for pid, cut in (("usbc_power", p.CUT_USBC), ("micro_hdmi_0", p.CUT_MICROHDMI), ("micro_hdmi_1", p.CUT_MICROHDMI)):
        X, _ = fn(jv(ports[pid]["along"]), 0); xs += [X - cut[0] / 2, X + cut[0] / 2]
    hcut = max(p.CUT_USBC[1], p.CUT_MICROHDMI[1])
    X0, X1 = min(xs), max(xs)
    m = window("y", -W / 2 - 1, -W / 2 + w + 1, (X0 + X1) / 2 + FX0, X1 - X0, ZF + zc_c - hcut / 2, ZF + zc_c + hcut / 2)
    out.append(("front: USB-C + micro-HDMI x2", m, dict(wall="front", X=(X0, X1), Z=(zc_c - hcut / 2, zc_c + hcut / 2))))
    # right wall: Ethernet + USB stacks (jacks end flush with the outer face -> jack + clearance)
    for pid in ("ethernet", "usb_stack_a", "usb_stack_b"):
        pr = ports[pid]; _, Y = fn(85, jv(pr["along"]))
        bw, bh = jv(pr["body_w"]), jv(pr["body_h"]); zc = zpcb_top + jv(pr["z_c"])
        ww, hh = bw + 2 * p.CUT_JACK_CLEAR, bh + 2 * p.CUT_JACK_CLEAR
        m = window("x", L / 2 - w - 1, L / 2 + 1, Y + FY0, ww, ZF + zc - hh / 2, ZF + zc + hh / 2)
        out.append((f"right: {pid}", m, dict(wall="right", Y=(Y - ww / 2, Y + ww / 2), Z=(zc - hh / 2, zc + hh / 2))))
    # right wall: ESP32 micro-USB (plug body must enter the wall)
    part, pl, fn = placed("esp32"); pr = part["ports"][0]
    Xe, Ye = fn(jv(pr["along"]), 0)
    zc = pl["z_pcb"] + jv(part["pcb"]["T"]) + jv(pr["z_c"])
    ww, hh = p.CUT_MICROB
    m = window("x", L / 2 - w - 1, L / 2 + 1, Ye + FY0, ww, ZF + zc - hh / 2, ZF + zc + hh / 2)
    out.append(("right: ESP32 micro-USB", m, dict(wall="right", Y=(Ye - ww / 2, Ye + ww / 2), Z=(zc - hh / 2, zc + hh / 2))))
    return out

def deck():
    body = box(-L / 2, L / 2, -W / 2, W / 2, ZT, ZD)
    adds, cuts = [], []
    cw = cell["W"] + p.CHANNEL_CLEAR
    fixed_clear = p.CLEAR_HOLE[cell["fixed_thread"]]
    for name, sgn in SLOTS:
        xc, xcab, xfree = bar_x(sgn)
        xa, xb = sorted((xcab, xcab + sgn * BLK))
        adds.append(box(xa, xb, YC - p.BLOCK_W / 2, YC + p.BLOCK_W / 2, ZD - E, ZD + p.PEDESTAL_H))
        cuts.append(box(xa - 1, xb + 1, YC - cw / 2, YC + cw / 2, ZD + p.PEDESTAL_H - p.CHANNEL_DEPTH, ZD + p.PEDESTAL_H + 1))
        for h in cell["holes"]:
            cuts.append(cyl(fixed_clear, ZT - 1, ZD + p.PEDESTAL_H + 1, "z", (xcab + sgn * h, YC, 0)))
        # overload-stop posts under the platform corners
        s = p.STOP_POST
        for ox in (-1, 1):
            for oy in (-1, 1):
                px, py = xc + ox * (PLATE_L / 2 - s / 2 - 2), YC + oy * (PLATE_W / 2 - s / 2 - 2)
                adds.append(box(px - s / 2, px + s / 2, py - s / 2, py + s / 2, ZD - E, PLATE_Z0 - p.STOP_GAP))
        # load-cell lead hole
        lx, ly = lead_hole_xy(sgn)
        cuts.append(cyl(p.LEAD_HOLE, ZT - 1, ZD + 1, "z", (lx, ly, 0)))
        # strain relief: zip-tie bridge beside the lead hole (tie loops round the lead before it drops,
        # so a tug on the harness pulls on the deck, not on the gauge or the HX711 screw terminals)
        zw, zh = p.ZIP_SLOT
        by0 = ly + p.LEAD_HOLE / 2 + 1.5; by1 = by0 + 7.0
        adds.append(box(lx - 3.5, lx + 3.5, by0, by1, ZD - E, ZD + 5.0))
        cuts.append(box(lx - 5, lx + 5, (by0 + by1) / 2 - zw / 2, (by0 + by1) / 2 + zw / 2, ZD + 1.2, ZD + 1.2 + zh))
        # LED: hole, bezel ring, engraved slot name
        bo, bh = p.LED_BEZEL
        adds.append(cyl(bo, ZD - E, ZD + bh, "z", (xc, LED_Y, 0)))
        cuts.append(cyl(p.LED_D + 0.3, ZT - 1, ZD + bh + 1, "z", (xc, LED_Y, 0)))
        px_, dep = p.LABEL_PX
        cuts.append(pixel_text(name, px_, xc + 14.0, LED_Y, ZD - dep, ZD + 1, plane="xy"))
    # deck screws
    for (x, y) in boss_positions():
        cuts.append(cyl(p.CLEAR_HOLE["M3"], ZT - 1, ZD + 1, "z", (x, y, 0)))
    # vent grille over the Pi + cooler (layout A lid_vent), kept off the pedestal, posts and LED
    vx0, vx1 = (jv(v) + FX0 for v in LAY["lid_vent"]["x"])
    vy0, vy1 = (jv(v) + FY0 for v in LAY["lid_vent"]["y"])
    vw, vp = p.VENT
    y_top = YC - p.BLOCK_W / 2 - 2.0
    stop_y = YC - (PLATE_W / 2 - p.STOP_POST / 2 - 2)
    for x in np.arange(vx0 + 2, vx1 - 2, vp):
        bands = [(vy0 + 2, LED_Y - 7), (LED_Y + 7, min(vy1, y_top))] if abs(x - XC) < 8 else [(vy0 + 2, min(vy1, y_top))]
        for (ya, yb) in bands:
            if yb - ya > 3: cuts.append(box(x - vw / 2, x + vw / 2, ya, yb, ZT - 1, ZD + 1))
    return D(U(body, *adds), cuts)

def platform():
    """One weigh platform in its S2 position (S1 = same part rotated 180 deg about z)."""
    xc, _, xfree = bar_x(1)
    body = box(xc - PLATE_L / 2, xc + PLATE_L / 2, YC - PLATE_W / 2, YC + PLATE_W / 2, PLATE_Z0, PLATE_Z1)
    lips = []
    sx, sy = SEAT[0] / 2, SEAT[1] / 2; wl, lg = p.LIP_WALL, p.LIP_LEG
    for ox in (-1, 1):
        for oy in (-1, 1):
            cx, cy = xc + ox * (sx + wl / 2), YC + oy * (sy + wl / 2)
            lips.append(box(cx - wl / 2, cx + wl / 2, cy - oy * (lg - wl / 2) if oy > 0 else cy - wl / 2, cy + wl / 2 if oy > 0 else cy + (lg - wl / 2), PLATE_Z1 - E, PLATE_Z1 + p.LIP_H))
            ex = xc + ox * sx; ey = cy
            lips.append(box(*sorted((ex, ex - ox * (lg - wl))), cy - wl / 2, cy + wl / 2, PLATE_Z1 - E, PLATE_Z1 + p.LIP_H))
    # fix the y-leg: rebuild cleanly
    lips = []
    for ox in (-1, 1):
        for oy in (-1, 1):
            # x-wall of the L (runs along y), outside the seat in x
            x0, x1 = sorted((xc + ox * sx, xc + ox * (sx + wl)))
            y0, y1 = sorted((YC + oy * (sy + wl), YC + oy * (sy + wl - lg)))
            lips.append(box(x0, x1, y0, y1, PLATE_Z1 - E, PLATE_Z1 + p.LIP_H))
            # y-wall of the L (runs along x)
            x0, x1 = sorted((xc + ox * (sx + wl), xc + ox * (sx + wl - lg)))
            y0, y1 = sorted((YC + oy * sy, YC + oy * (sy + wl)))
            lips.append(box(x0, x1, y0, y1, PLATE_Z1 - E, PLATE_Z1 + p.LIP_H))
    m = U(body, *lips)
    cuts = []
    # 45-deg lead-in chamfer on the lip inner top edges (1.5 mm)
    c = 1.5
    for ox in (-1, 1):
        xi = xc + ox * sx
        cuts.append(hull([(xi + ox * c, YC + s * (sy + wl + 1), PLATE_Z1 + p.LIP_H + E) for s in (-1, 1)] +
                         [(xi - ox * 0.01, YC + s * (sy + wl + 1), PLATE_Z1 + p.LIP_H + E) for s in (-1, 1)] +
                         [(xi - ox * 0.01, YC + s * (sy + wl + 1), PLATE_Z1 + p.LIP_H - c) for s in (-1, 1)]))
    for oy in (-1, 1):
        yi = YC + oy * sy
        cuts.append(hull([(xc + s * (sx + wl + 1), yi + oy * c, PLATE_Z1 + p.LIP_H + E) for s in (-1, 1)] +
                         [(xc + s * (sx + wl + 1), yi - oy * 0.01, PLATE_Z1 + p.LIP_H + E) for s in (-1, 1)] +
                         [(xc + s * (sx + wl + 1), yi - oy * 0.01, PLATE_Z1 + p.LIP_H - c) for s in (-1, 1)]))
    clear = p.CLEAR_HOLE[cell["free_thread"]]
    for h in cell["holes"]:
        x = xfree - h
        cuts += [cyl(clear, PLATE_Z0 - 1, PLATE_Z1 + 1, "z", (x, YC, 0)), cyl(CB_D, PLATE_Z1 - CB_DEPTH, PLATE_Z1 + 1, "z", (x, YC, 0))]
    return D(m, cuts)

def platform_spacer():
    """Free-end spacer in its S2 position: channel faces DOWN onto the bar top."""
    _, _, xfree = bar_x(1)
    z0 = BAR_Z1 - p.CHANNEL_DEPTH
    body = box(xfree - BLK, xfree, YC - p.BLOCK_W / 2, YC + p.BLOCK_W / 2, z0, z0 + p.SPACER_H)
    cw = cell["W"] + p.CHANNEL_CLEAR
    cuts = [box(xfree - BLK - 1, xfree + 1, YC - cw / 2, YC + cw / 2, z0 - 1, BAR_Z1)]
    clear = p.CLEAR_HOLE[cell["free_thread"]]
    for h in cell["holes"]:
        cuts.append(cyl(clear, z0 - 1, z0 + p.SPACER_H + 1, "z", (xfree - h, YC, 0)))
    return D(body, cuts)

def tote(label):
    """Mini tote at the origin (base z=0), ballast wells in a thick floor, raised ID on the front (-y)."""
    (bl, bw), (rl, rw), H, w = p.TOTE_BASE, p.TOTE_RIM, p.TOTE_H, p.TOTE_WALL
    def dims(z):  # outer dims at height z
        t = z / H; return bl + (rl - bl) * t, bw + (rw - bw) * t
    outer = frustum_rect(bl, bw, rl, rw, 0, H)
    fl = 1.5  # top flange
    flange = hull([(sx * rl / 2, sy * rw / 2, H - 3 - fl) for sx in (-1, 1) for sy in (-1, 1)] +
                  [(sx * (rl / 2 + fl), sy * (rw / 2 + fl), z) for sx in (-1, 1) for sy in (-1, 1) for z in (H - 3, H)])
    l0, w0 = dims(TOTE_FLOOR); 
    cavity = frustum_rect(l0 - 2 * w, w0 - 2 * w, rl - 2 * w + (rl - bl) / H, rw - 2 * w + (rw - bw) / H, TOTE_FLOOR, H + 1)
    body = U(outer, flange)
    cuts = [cavity]
    nx, ny, _ = p.BALLAST_WELLS; pitch = WELL_D + 2.4
    for i in range(nx):
        for j in range(ny):
            x = (i - (nx - 1) / 2) * pitch; y = (j - (ny - 1) / 2) * pitch
            cuts.append(cyl(WELL_D, TOTE_FLOOR - WELL_DEPTH, TOTE_FLOOR + E, "z", (x, y, 0)))
    hw, hh = p.TOTE_HANDLE
    for sx in (-1, 1):
        cuts.append(window("x", sx * (rl / 2 - 8), sx * (rl / 2 + 5), 0.0, hw, H - 22, H - 22 + hh))
    m = D(body, cuts)
    # raised label on the front face, tilted with the wall taper
    px, raise_h = p.TOTE_LABEL
    lab = pixel_text(label, px, 0.0, 0.0, -raise_h, 0.8, plane="xz")
    phi = math.atan2((rw - bw) / 2, H)
    lab.apply_transform(rotation_matrix(phi, (1, 0, 0)))
    zc = 34.0
    lab.apply_translation((0, -dims(zc)[1] / 2, zc))
    return U(m, lab)

def ballast_cover():
    (bl, bw), (rl, rw), H, w = p.TOTE_BASE, p.TOTE_RIM, p.TOTE_H, p.TOTE_WALL
    t = TOTE_FLOOR / H; l0 = bl + (rl - bl) * t - 2 * w - 0.6; w0 = bw + (rw - bw) * t - 2 * w - 0.6
    m = box(-l0 / 2, l0 / 2, -w0 / 2, w0 / 2, 0, p.BALLAST_COVER_T)
    return D(m, [cyl(4.0, -1, 3, "z", (sx * (l0 / 2 - 6), 0, 0)) for sx in (-1, 1)])

def wheel():
    m = U(cyl(p.WHEEL_D, 0, p.WHEEL_W, "z"), cyl(p.WHEEL_HUB[0], p.WHEEL_W - E, p.WHEEL_W + p.WHEEL_HUB[1], "z"))
    m = D(m, [cyl(p.CLEAR_HOLE["M3"], -1, p.WHEEL_W + p.WHEEL_HUB[1] + 1, "z"),
              # tread groove for looks/grip (V groove, prints without support)
              ])
    return m

def handle():
    """Flat push handle on the LEFT end wall, built in place (plate in the y-z plane, x thickness)."""
    t, pw = p.HANDLE_T, p.HANDLE_POST
    x0, x1 = -L / 2 - t, -L / 2
    ym = W / 2 - 4
    plate = box(x0, x1, -ym, ym, Z0 + 3, ZD)
    ztop = ZD + p.HANDLE_H
    posts = [box(x0, x1, s * ym - pw / 2 * (1 + s) if s > 0 else -ym, s * ym if s > 0 else -ym + pw, ZD - E, ztop) for s in (1, -1)]
    posts = [box(x0, x1, ym - pw, ym, ZD - E, ztop), box(x0, x1, -ym, -ym + pw, ZD - E, ztop)]
    bar = box(x0, x1, -ym, ym, ztop - pw, ztop)
    m = U(plate, *posts, bar)
    cuts = [cyl(p.CLEAR_HOLE["M3"], x0 - 1, x1 + 1, "x", (0, sy * p.HANDLE_SCREW_Y, HANDLE_SCREW_Z)) for sy in (-1, 1)]
    # lighten the plate with a window (keeps webs >= 9 mm)
    cuts.append(box(x0 - 1, x1 + 1, -ym + 14, ym - 14, Z0 + 12, ZD - 6))
    return D(m, cuts)

def qr_stand(card):
    th = math.radians(p.QR_TILT); face = card + 12.0; wid = card + 8.0
    top = (face * math.cos(th), face * math.sin(th)); back = (top[0] + face * math.sin(th) * 0.35, 0.0)
    prof = [(0.0, 0.0), top, back]
    pts = [(x, y, z) for (y, z) in prof for x in (-wid / 2, wid / 2)]
    m = hull(pts)
    # label pocket on the front face
    pk = box(-card / 2, card / 2, -p.QR_POCKET_DEPTH, 1.0, 0, card)
    pk.apply_transform(rotation_matrix(-(math.pi / 2 - th), (1, 0, 0)))
    off = 7.0
    pk.apply_translation((0, off * math.cos(th), off * math.sin(th)))
    # hollow the back so it prints fast (keeps 2.4 walls)
    return D(m, [pk])

# ------------------------------------------------------------------ proxies (AABBs, cart frame)
def proxies():
    """name -> (aabb, kind). kind: board | env (keep-out envelope) | jack | plug | hw"""
    out = {}
    def add(name, X0, X1, Y0, Y1, Z0_, Z1_, kind):
        a = bay2cart(X0, Y0, Z0_); b = bay2cart(X1, Y1, Z1_)
        out[name] = ((a[0], b[0], a[1], b[1], a[2], b[2]), kind)
    # Pi 5
    part, pl, fn = placed("pi"); zp = pl["z_pcb"]; T_ = jv(part["pcb"]["T"])
    x0, x1, y0, y1 = rect_local(fn, 0, 0, 85, 56)
    add("pi_pcb", x0, x1, y0, y1, zp, zp + T_, "board")
    top = zp + T_ + jv(part["cooler"]["top_above_pcb"]) + jv(part["cooler"]["min_air_gap_above"])
    add("pi_top_env(cooler+air)", x0, x1, y0, y1, zp + T_, top, "env")
    for pr in part["ports"]:
        if not pr["external"]: continue
        a = jv(pr["along"]); bw, bh = jv(pr["body_w"]), jv(pr["body_h"]); zc = zp + T_ + jv(pr["z_c"]); pro = jv(pr["protrude"])
        if pr["edge"] == "-y":
            X, _ = fn(a, 0); add(f"jack:{pr['id']}", X - bw / 2, X + bw / 2, y0 - pro, y0 + 7, zc - bh / 2, zc + bh / 2, "jack")
        else:
            _, Y = fn(85, a); add(f"jack:{pr['id']}", x1 - 14, x1 + pro, Y - bw / 2, Y + bw / 2, zc - bh / 2, zc + bh / 2, "jack")
    # plug bodies (straight out of each jack, 40 mm)
    for pid, (pw_, ph_) in (("usbc_power", p.PLUG_USBC), ("micro_hdmi_0", p.PLUG_MICROHDMI), ("micro_hdmi_1", p.PLUG_MICROHDMI)):
        pr = [q for q in part["ports"] if q["id"] == pid][0]; X, _ = fn(jv(pr["along"]), 0); zc = zp + T_ + jv(pr["z_c"])
        add(f"plug:{pid}", X - pw_ / 2, X + pw_ / 2, y0 - 40, y0 - jv(pr["protrude"]), zc - ph_ / 2, zc + ph_ / 2, "plug")
    for pid in ("usb_stack_a", "usb_stack_b"):
        pr = [q for q in part["ports"] if q["id"] == pid][0]; _, Y = fn(85, jv(pr["along"]))
        for k, zc in enumerate((zp + T_ + 4.0, zp + T_ + 12.0)):   # two plugs per stack (ASSUMPTION: jack centres ~4 / ~12 above PCB)
            add(f"plug:{pid}{'ab'[k]}", x1 + 3.0, x1 + 43.0, Y - p.PLUG_USBA[0] / 2, Y + p.PLUG_USBA[0] / 2, zc - p.PLUG_USBA[1] / 2, zc + p.PLUG_USBA[1] / 2, "plug")
    # ESP32
    part, pl, fn = placed("esp32"); ze = pl["z_pcb"]; T_ = jv(part["pcb"]["T"])
    ex0, ex1, ey0, ey1 = rect_local(fn, 0, 0, jv(part["pcb"]["L"]), jv(part["pcb"]["W"]))
    add("esp32_pcb", ex0, ex1, ey0, ey1, ze, ze + T_, "board")
    ax0, ax1, ay0, ay1 = rect_local(fn, (27.94 - 18) / 2, jv(part["pcb"]["W"]) - (25.5 - 6.04), (27.94 + 18) / 2, jv(part["pcb"]["W"]) + 6.04)
    add("esp32_module+antenna", ax0, ax1, ay0, ay1, ze + T_, ze + T_ + 3.1, "board")
    rows = [rect_local(fn, 0, 0, 2.54, jv(part["pcb"]["W"])), rect_local(fn, 27.94 - 2.54, 0, 27.94, jv(part["pcb"]["W"]))]
    for k, r in enumerate(rows):
        add(f"esp32_jumpers_row{k + 1}(env)", r[0], r[1], r[2], r[3], ze - jv(part["below_pcb"]), ze, "env")
    pr = part["ports"][0]; X, Y = fn(jv(pr["along"]), 0); zc = ze + T_ + jv(pr["z_c"])
    bw, bh = jv(pr["body_w"]), jv(pr["body_h"])
    add("jack:esp32_micro_usb", X - 6, X + jv(pr["protrude"]), Y - bw / 2, Y + bw / 2, zc - bh / 2, zc + bh / 2, "jack")
    add("plug:esp32_micro_usb", X + jv(pr["protrude"]), X + 40, Y - p.PLUG_MICROB[0] / 2, Y + p.PLUG_MICROB[0] / 2, zc - p.PLUG_MICROB[1] / 2, zc + p.PLUG_MICROB[1] / 2, "plug")
    # HX711s
    for hid in ("hx711_S1", "hx711_S2"):
        part, pl, fn = placed(hid); zh = pl["z_pcb"]; T_ = jv(part["pcb"]["T"])
        Lh, Wh = jv(part["pcb"]["L"]), jv(part["pcb"]["W"]); bz = jv(part["wire_bend_zone"])
        x0, x1, y0, y1 = rect_local(fn, 0, 0, Lh, Wh)
        add(f"{hid}_pcb", x0, x1, y0, y1, zh, zh + T_, "board")
        add(f"{hid}_above(env)", x0, x1, y0, y1, zh + T_, zh + T_ + jv(part["above_pcb_max"]), "env")
        a = rect_local(fn, -bz, 0, 0, Wh); add(f"{hid}_bend_cell(env)", a[0], a[1], a[2], a[3], 0.2, zh + T_ + jv(part["above_pcb_max"]), "env")
        a = rect_local(fn, Lh, 0, Lh + bz, Wh); add(f"{hid}_bend_mcu(env)", a[0], a[1], a[2], a[3], 0.2, zh + T_ + jv(part["above_pcb_max"]), "env")
    # microSD access zone (Pulse: keep 5 mm clear off the -x edge)
    part, pl, fn = placed("pi"); zp = pl["z_pcb"]
    a = rect_local(fn, -5, 22, 0, 34); add("pi_microsd_access(env)", a[0], a[1], a[2], a[3], zp - 3, zp + 2, "env")
    # cart-frame proxies
    def addc(name, a, kind): out[name] = (a, kind)
    for name, sgn in SLOTS:
        xc, xcab, xfree = bar_x(sgn)
        addc(f"bar_{name}", (min(xcab, xfree), max(xcab, xfree), YC - cell["W"] / 2, YC + cell["W"] / 2, BAR_Z0, BAR_Z1), "hw")
        dk, k = p.CAP_HEAD[cell["fixed_thread"]]
        for i, h in enumerate(cell["holes"]):
            x = xcab + sgn * h
            addc(f"screw_head_fixed_{name}_{i}", (x - dk / 2, x + dk / 2, YC - dk / 2, YC + dk / 2, ZT - k, ZT), "hw")
        led_mesh = U(cyl(p.LED_FLANGE_D, ZT - 1.0, ZT, "z", (xc, LED_Y, 0)), cyl(p.LED_D, ZT - E, ZT - 1.0 + p.LED_LEN, "z", (xc, LED_Y, 0)))
        addc(f"led_{name}", (xc - p.LED_FLANGE_D / 2, xc + p.LED_FLANGE_D / 2, LED_Y - p.LED_FLANGE_D / 2, LED_Y + p.LED_FLANGE_D / 2, ZT - 1.0, ZT - 1.0 + p.LED_LEN), "hw")
        MESH_PROXY[f"led_{name}"] = led_mesh
        kd, kh = p.LED_KEEPOUT
        addc(f"led_{name}_legs(env)", (xc - kd / 2, xc + kd / 2, LED_Y - kd / 2, LED_Y + kd / 2, ZT - 1.0 - kh, ZT - 1.0), "env")
    return out

MESH_PROXY = {}
def aabb_mesh(a): return box(*a)
def proxy_mesh(name, a): return MESH_PROXY.get(name) or box(*a)

# ------------------------------------------------------------------ assembly
def assemble():
    parts = {}
    parts["tub"] = tub(); parts["deck"] = deck()
    plat = platform(); spc = platform_spacer()
    R180 = rotation_matrix(math.pi, (0, 0, 1), point=(0, YC, 0))
    parts["platform_S2"] = plat; parts["platform_S1"] = T(plat, R180)
    parts["spacer_S2"] = spc; parts["spacer_S1"] = T(spc, R180)
    t1, t2 = tote("T01"), tote("T02")
    parts["tote_T01"] = mv(t1, -XC, YC, PLATE_Z1); parts["tote_T02"] = mv(t2, XC, YC, PLATE_Z1)
    cov = ballast_cover()
    parts["cover_T01"] = mv(cov, -XC, YC, PLATE_Z1 + TOTE_FLOOR); parts["cover_T02"] = mv(cov, XC, YC, PLATE_Z1 + TOTE_FLOOR)
    wh = wheel()
    for sx in (-1, 1):
        for sy in (-1, 1):
            # wheel axis along y; hub faces the boss
            m = wh.copy()
            m.apply_transform(rotation_matrix(-sy * math.pi / 2, (1, 0, 0)))  # z -> -sy*y ... hub end toward wall
            yb = sy * (W / 2 + p.AXLE_BOSS[1])  # boss outer face
            b = m.bounds
            ytarget = yb if sy > 0 else yb
            # place so the hub face touches the boss face
            if sy > 0: m.apply_translation((sx * WHEEL_X, yb - b[0][1] + 0.0, AXLE_Z))
            else: m.apply_translation((sx * WHEEL_X, yb - b[1][1] - 0.0, AXLE_Z))
            parts[f"wheel_{'LR'[sx > 0]}{'FB'[sy > 0]}"] = m
    parts["handle"] = handle()
    return parts, cov, wh, t1, t2

# ------------------------------------------------------------------ checks
def vol(a, b):
    try:
        if not (np.all(a.bounds[0] < b.bounds[1]) and np.all(b.bounds[0] < a.bounds[1])): return 0.0
        r = I(a, b); return float(abs(r.volume)) if len(r.faces) else 0.0
    except Exception as ex:
        return -1.0

TOL = 0.05   # mm^3: coincident faces may leave numeric dust

def run_checks(parts, prox):
    rows = []
    def row(name, ok, detail): rows.append(dict(check=name, result="PASS" if ok else "FAIL", detail=detail))
    # 0. datasheet values in params_mini.py vs Pulse's electronics_fit.json (geometry comes from the JSON;
    #    this proves the two independent transcriptions of the drawings agree)
    pi, es, hx = PARTS["rpi5"], PARTS["esp32_devkitc_v4"], PARTS["hx711_sparkfun"]
    pport = {q["id"]: jv(q["along"]) for q in pi["ports"]}
    def same(a, b): return np.allclose(np.array(a, dtype=float), np.array(b, dtype=float), atol=0.01)
    xc = [("Pi 5 PCB 85 x 56", (p.PI_L, p.PI_W), (jv(pi["pcb"]["L"]), jv(pi["pcb"]["W"]))),
          ("Pi 5 holes 58 x 49 from 3.5", p.PI_HOLES, [jv(h) for h in pi["holes"]["xy"]]),
          ("Pi 5 hole d 2.7", p.PI_HOLE_D, jv(pi["holes"]["d"])),
          ("Pi 5 USB-C / HDMI0 / HDMI1 centres", (p.PI_USBC_X, *p.PI_HDMI_X), (pport["usbc_power"], pport["micro_hdmi_0"], pport["micro_hdmi_1"])),
          ("Pi 5 Ethernet / USB stack centres", (p.PI_ETH_Y, p.PI_USBA_Y[1], p.PI_USBA_Y[0]), (pport["ethernet"], pport["usb_stack_a"], pport["usb_stack_b"])),
          ("Active Cooler 63.5 x 42.5 x 13.7", p.COOLER, (jv(pi["cooler"]["L"]), jv(pi["cooler"]["W"]), jv(pi["cooler"]["H_dim"]))),
          ("ESP32 PCB 48.26 x 27.94", p.ESP_PCB, (jv(es["pcb"]["W"]), jv(es["pcb"]["L"]))),
          ("ESP32 antenna overhang 6.04", p.ESP_ANT_OVER, jv(es["antenna_overhang"])),
          ("HX711 PCB 30.48 x 22.86", p.HX_PCB, (jv(hx["pcb"]["L"]), jv(hx["pcb"]["W"]))),
          ("HX711 holes (SparkFun STAND-OFF)", p.HX_HOLES, [jv(h) for h in hx["holes"]["xy"]])]
    for name, mine, theirs in xc:
        row(f"datasheet cross-check vs electronics_fit.json: {name}", same(mine, theirs), f"params_mini {mine} / json {theirs}")
    static = U(parts["tub"], parts["deck"], parts["handle"], *[parts[k] for k in parts if k.startswith("wheel_")])
    moving = {s: U(parts[f"platform_{s}"], parts[f"spacer_{s}"], parts[f"tote_{'T01' if s == 'S1' else 'T02'}"], parts[f"cover_{'T01' if s == 'S1' else 'T02'}"]) for s, _ in SLOTS}
    # 1. printed parts vs each other in the assembly
    keys = list(parts)
    allowed_touch = set()
    worst = 0.0; offenders = []
    for i in range(len(keys)):
        for j in range(i + 1, len(keys)):
            v_ = vol(parts[keys[i]], parts[keys[j]])
            if v_ > TOL or v_ < 0: offenders.append(f"{keys[i]}x{keys[j]}={v_:.3f}")
            worst = max(worst, v_)
    row("printed parts: pairwise interference in assembly", not offenders, f"max {worst:.3f} mm3" + (" ; " + ", ".join(offenders) if offenders else ""))
    # 2. every proxy vs static structure (boards/envelopes/jacks/plugs/hardware), with intended contacts excluded
    for name, (a, kind) in prox.items():
        m = proxy_mesh(name, a)
        if name.startswith("bar_"):
            # bar is clamped by pedestal (fixed end) and spacer (free end): check its flex zone only
            x0, x1 = a[0] + BLK + 0.5, a[1] - BLK - 0.5
            flex = box(x0, x1, a[2] - 1.0, a[3] + 1.0, a[4] - 2.0, a[5] + 2.0)
            s = parts["S1" if a[0] < 0 else "S2"] if False else None
            v1 = vol(flex, static); slot = "S1" if a[0] < 0 else "S2"
            v2 = vol(flex, moving[slot]); v3 = vol(m, moving["S2" if slot == "S1" else "S1"])
            row(f"{name}: gauge zone free (+/-1 mm side, +/-2 mm top/bottom)", v1 <= TOL and v2 <= TOL and v3 <= TOL, f"vs chassis {v1:.3f}, vs own platform {v2:.3f}, vs other {v3:.3f} mm3")
            continue
        v1 = vol(m, static)
        v2 = max(vol(m, moving["S1"]), vol(m, moving["S2"]))
        row(f"{kind}: {name} clear of printed parts", v1 <= TOL and v2 <= TOL, f"{v1:.3f} / {v2:.3f} mm3")
    # 3. boards with FIT_CLEAR grown sideways + up (supports touch only the bottom face)
    c = p.FIT_CLEAR
    for name, (a, kind) in prox.items():
        if kind != "board": continue
        g = (a[0] - c, a[1] + c, a[2] - c, a[3] + c, a[4] + 0.001, a[5] + c)
        v1 = vol(aabb_mesh(g), static)
        row(f"fit: {name} + {c:.2f} mm clearance", v1 <= TOL, f"{v1:.3f} mm3")
    # 4. proxies vs each other (boards, envelopes, hardware must not overlap)
    names = [n for n in prox if not n.startswith("plug:")]
    bad = []
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            a, b = prox[names[i]][0], prox[names[j]][0]
            ov = all(a[2 * k] < b[2 * k + 1] - 1e-6 and b[2 * k] < a[2 * k + 1] - 1e-6 for k in range(3))
            own = names[i].split("_")[0] == names[j].split("_")[0] or (names[i].startswith("jack") or names[j].startswith("jack"))
            if ov and not own: bad.append(f"{names[i]} x {names[j]}")
    row("electronics proxies: no overlaps between boards / envelopes / hardware", not bad, "; ".join(bad) if bad else "none")
    # 5. plug-body pass (window - body >= 2 x FIT_CLEAR) + no plug hits the tub
    for nm, w_, info in port_windows():
        pass
    checks = [("USB-C plug body", p.CUT_USBC, p.PLUG_USBC), ("micro-HDMI plug body", p.CUT_MICROHDMI, p.PLUG_MICROHDMI),
              ("ESP32 micro-B plug body", p.CUT_MICROB, p.PLUG_MICROB)]
    for nm, cut, body in checks:
        mw, mh = (cut[0] - body[0]) / 2, (cut[1] - body[1]) / 2
        row(f"plug pass: {nm} {body[0]}x{body[1]} through {cut[0]}x{cut[1]} window", min(mw, mh) >= c - 1e-9, f"margin {mw:.2f} / {mh:.2f} per side (need >= {c:.2f})")
    row("plug pass: ESP32 micro-USB window >= 12 x 9.5 (Sentinel)", p.CUT_MICROB[0] >= 12 and p.CUT_MICROB[1] >= 9.5, f"{p.CUT_MICROB}")
    # 6. weigh platforms float: rest gaps, stop engages first, lateral play
    for s, sgn in SLOTS:
        mvg = moving[s]; other = moving["S2" if s == "S1" else "S1"]
        bar = aabb_mesh(prox[f"bar_{s}"][0])
        stops_only = parts["deck"]
        v_rest = vol(mvg, static) + vol(mvg, other)
        row(f"{s} platform+tote float at rest (no contact with chassis or other slot)", v_rest <= TOL, f"{v_rest:.3f} mm3")
        d = p.STOP_GAP + 0.3
        dn = mv(mvg, 0, 0, -d)
        no_stop = D(static, [box(-L, L, -W, W, ZD + 0.01, PLATE_Z0 - p.STOP_GAP + 0.01)]) if False else None
        v_eng = vol(mv(mvg, 0, 0, -(p.STOP_GAP + 0.1)), parts["deck"])
        row(f"{s} overload stop engages after {p.STOP_GAP} mm travel", v_eng > TOL and vol(mv(mvg, 0, 0, -(p.STOP_GAP - 0.1)), static) <= TOL, f"contact at {p.STOP_GAP + 0.1:.1f} mm: {v_eng:.2f} mm3; none at {p.STOP_GAP - 0.1:.1f} mm")
        # bar top to platform: platform must land on stops before touching the bar's fixed end
        v_bar = vol(mv(mvg, 0, 0, -(p.STOP_GAP + 0.1)), D(bar, [box(*sorted((bar_x(sgn)[2], bar_x(sgn)[2] - sgn * (BLK + 0.5))), -W, W, 0, 200)]))
        row(f"{s} at stop, platform still clear of the bar (except its own spacer end)", v_bar <= TOL, f"{v_bar:.3f} mm3")
        lat = 1.0
        vs = []
        for dx, dy in ((lat, 0), (-lat, 0), (0, lat), (0, -lat)):
            vs.append(vol(mv(mvg, dx, dy, 0), static) + vol(mv(mvg, dx, dy, 0), other))
        row(f"{s} lateral play >= {lat} mm in x and y", max(vs) <= TOL, "max " + f"{max(vs):.3f} mm3")
    # 7. tote seat + taper + neighbour gap
    (bl, bw), (rl, rw), H = p.TOTE_BASE, p.TOTE_RIM, p.TOTE_H
    zl = p.LIP_H - 1.5
    grow_x = (rl - bl) / 2 * zl / H; grow_y = (rw - bw) / 2 * zl / H
    m_seat = min(p.FIT_CLEAR - grow_x, p.FIT_CLEAR - grow_y)
    row("tote in seat: clearance at top of straight lip (taper included)", m_seat > 0, f"{m_seat:.3f} mm per side")
    gap_t = 2 * XC - (rl + 3.0)
    row("tote T01 rim clear of tote T02 rim", gap_t >= 3.0, f"{gap_t:.2f} mm")
    v_tt = vol(parts["tote_T01"], parts["tote_T02"])
    row("tote T01 vs T02 interference", v_tt <= TOL, f"{v_tt:.3f} mm3")
    # 8. heights / bay / hole patterns
    part, pl, fn = placed("pi")
    pi_top = pl["z_pcb"] + jv(part["pcb"]["T"]) + jv(part["cooler"]["top_above_pcb"]) + jv(part["cooler"]["min_air_gap_above"])
    row("Pi 5 top incl. cooler + air (25.6) under the deck", pi_top <= INNER_H - 1.0 and abs(pi_top - 25.6) < 0.05, f"Pi top {pi_top:.1f}, deck underside {INNER_H:.1f}")
    row("bay interior >= 142 x 90 x 31 (electronics_fit.json)", (L - 2 * p.WALL) >= BAY[0] and (W - 2 * p.WALL) >= BAY[1] and INNER_H >= max(BAY[2], 31.0), f"{L - 2 * p.WALL:.1f} x {W - 2 * p.WALL:.1f} x {INNER_H:.1f}")
    hx = PARTS["hx711_sparkfun"]["holes"]["xy"]; xs = sorted({jv(h)[0] for h in hx}); ys = sorted({jv(h)[1] for h in hx})
    row("HX711 hole pattern 25.40 x 17.78 (= +/-12.70, +/-8.89 from centre)", abs(xs[1] - xs[0] - 25.40) < 0.01 and abs(ys[1] - ys[0] - 17.78) < 0.01 and abs((xs[0] + xs[1]) / 2 - 30.48 / 2) < 0.01 and abs((ys[0] + ys[1]) / 2 - 22.86 / 2) < 0.01, f"{xs[1] - xs[0]:.2f} x {ys[1] - ys[0]:.2f}")
    ph = [jv(h) for h in PARTS["rpi5"]["holes"]["xy"]]
    row("Pi 5 hole pattern 58 x 49", abs(max(h[0] for h in ph) - min(h[0] for h in ph) - 58) < 0.01 and abs(max(h[1] for h in ph) - min(h[1] for h in ph) - 49) < 0.01, "from electronics_fit.json")
    e = PARTS["esp32_devkitc_v4"]
    row("ESP32 overall 54.30 = PCB 48.26 + antenna 6.04", abs(jv(e["pcb"]["W"]) + jv(e["antenna_overhang"]) - 54.30) < 0.01, f'{jv(e["pcb"]["W"])} + {jv(e["antenna_overhang"])} = {jv(e["pcb"]["W"]) + jv(e["antenna_overhang"]):.2f}')
    row("ESP32 pedestal fits between pin rows (<= 18 wide, height = z_pcb)", p.ESP_PEDESTAL[1] <= 18.0, f"{p.ESP_PEDESTAL}, h {PL['esp32']['z_pcb']}")
    row("load-cell flex gaps >= 2 mm (electronics_fit.json)", p.PEDESTAL_H - p.CHANNEL_DEPTH >= 2 and p.SPACER_H - p.CHANNEL_DEPTH >= 2, f"below {p.PEDESTAL_H - p.CHANNEL_DEPTH}, above {p.SPACER_H - p.CHANNEL_DEPTH}")
    fixed_eng = 16 - (p.DECK_T + p.PEDESTAL_H - p.CHANNEL_DEPTH)
    free_screw = 12 if cell["free_thread"] == "M5" else 10
    free_eng = free_screw - ((PLATE_T - CB_DEPTH) + (p.SPACER_H - p.CHANNEL_DEPTH))
    dmin = {"M4": 6.0, "M5": 7.5}
    row(f"screw engagement into bar (fixed {cell['fixed_thread']}x16, free {cell['free_thread']}x{free_screw}) >= 1.5d and < bar height",
        dmin[cell["fixed_thread"]] <= fixed_eng < cell["H"] and dmin[cell["free_thread"]] <= free_eng < cell["H"], f"fixed {fixed_eng:.1f}, free {free_eng:.1f} (bar {cell['H']})")
    walls = dict(tub_wall=p.WALL, floor=p.FLOOR, deck=p.DECK_T, tote_wall=p.TOTE_WALL, lip=p.LIP_WALL, ballast_cover=p.BALLAST_COVER_T)
    boss_wall = (p.INSERT_BOSS_OD - INSERT_HOLE) / 2
    row("min wall >= 1.6 (tub wall, floor, deck, tote wall, lip, ballast cover) and insert boss wall >= CNC Kitchen min",
        min(walls.values()) >= p.MIN_WALL - 1e-9 and boss_wall >= p.INSERT_MIN_WALL - 1e-9,
        f"thinnest {min(walls, key=walls.get)} {min(walls.values()):.2f}; insert boss wall {boss_wall:.2f} (min {p.INSERT_MIN_WALL})")
    return rows

# ------------------------------------------------------------------ mass / print estimates
def estimate(m, solid=False):
    vol_ = float(m.volume); area = float(m.area)
    shell = vol_ if solid else min(vol_, area * p.SHELL_T)
    extr = shell + (vol_ - shell) * (1.0 if solid else p.INFILL)
    g = extr / 1000 * p.PLA_DENSITY
    hrs = extr / p.FLOW_MM3_S / 3600
    return round(g, 1), round(hrs, 2)

# ------------------------------------------------------------------ render (numpy z-buffer, zrender.py)
def render(meshes, path, title, elev=24, azim=-60, size=(12, 8), sub=None):
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    from zrender import render_rgb
    w, h = int(size[0] * 100), int(size[1] * 100) - 90
    img = render_rgb(meshes, elev=elev, azim=azim, width=w, height=h)
    fig = plt.figure(figsize=size, dpi=100); ax = fig.add_axes([0, 0, 1, (h / 100) / size[1]])
    ax.imshow(img, interpolation="antialiased"); ax.set_axis_off()
    fig.suptitle(title + ("\n" + sub if sub else ""), fontsize=11, y=0.985)
    fig.savefig(path, dpi=100); plt.close(fig)

# ------------------------------------------------------------------ print-ready parts
def print_parts(parts, cov, wh, t1, t2):
    """filename -> (mesh in print orientation, qty, orientation note, desc)"""
    def floor0(m):
        m = m.copy(); b = m.bounds; m.apply_translation((-(b[0][0] + b[1][0]) / 2, -(b[0][1] + b[1][1]) / 2, -b[0][2])); return m
    out = {}
    out["mini_tub.stl"] = (floor0(parts["tub"]), 1, "floor down, open top up; port windows have 45 deg shoulders", "chassis tub: electronics bay (layout A), deck/handle/axle inserts, Pi + HX711 standoffs, ESP32 pedestal")
    out["mini_deck.stl"] = (floor0(parts["deck"]), 1, "flat bottom down (pedestals, stop posts, LED bezels up)", "deck/lid: load-cell pedestals, overload stops, LED holes, S1/S2 engraving, vent grille over the Pi")
    out["mini_platform.stl"] = (floor0(parts["platform_S2"]), 2, "flat bottom down, corner lips up", "weigh platform (S1 and S2 are the same part, S1 turned 180 deg)")
    sp = parts["spacer_S2"].copy(); sp = T(sp, rotation_matrix(math.pi, (1, 0, 0)))
    out["mini_platform_spacer.stl"] = (floor0(sp), 2, "channel UP (flat face on the bed)", "free-end spacer between bar top and platform; print 100% infill")
    out["mini_tote_T01.stl"] = (floor0(t1), 1, "base down, open top up", "mini tote T01: coin-ballast wells, end hand-holes, raised T01 on the front")
    out["mini_tote_T02.stl"] = (floor0(t2), 1, "base down, open top up", "mini tote T02 (same mass by design)")
    out["mini_tote_ballast_cover.stl"] = (floor0(cov), 2, "flat", "drop-in cover over the ballast wells, one per tote")
    out["mini_wheel.stl"] = (floor0(wh), 4, "flat, hub up", "wheel, turns on an M3 screw into the axle-boss insert")
    hd = T(parts["handle"], rotation_matrix(math.pi / 2, (0, 1, 0)))   # plate (y-z) -> lies flat
    out["mini_handle.stl"] = (floor0(hd), 1, "lying flat (6 mm thick)", "push handle, LEFT end wall, 2x M3 into inserts")
    for c in p.QR_SIZES:
        q = T(qr_stand(c), rotation_matrix(math.pi / 2, (0, 1, 0)))
        out[f"mini_bay_qr_stand_{int(c)}mm.stl"] = (floor0(q), 1, "on its side (triangle face down)", f"bay QR label stand, {c:g} mm pocket (any ST:BAY:A1..B3 label from labels/stocktrace_labels.pdf)")
    return out

def pack_plates(items, bed, gap=5.0, step=2.5):
    """Bottom-left grid packing of (name, w, h) footprints onto beds (gap between parts, both rotations).
    Returns list of plates [(name, x, y, w, h)]. Largest parts first."""
    plates = []
    def fits(pl, x, y, w, h):
        if x + w > bed[0] + 1e-6 or y + h > bed[1] + 1e-6: return False
        return all(x >= a + aw + gap or a >= x + w + gap or y >= b + bh + gap or b >= y + h + gap for (_, a, b, aw, bh) in pl)
    for name, w, h in sorted(items, key=lambda t: -t[1] * t[2]):
        done = False
        new = []
        for pl in plates + [new]:
            for y in np.arange(0, bed[1], step):
                for x in np.arange(0, bed[0], step):
                    for ww, hh in ((w, h), (h, w)):
                        if fits(pl, x, y, ww, hh):
                            pl.append((name, float(x), float(y), ww, hh)); done = True; break
                    if done: break
                if done: break
            if done:
                if pl is new: plates.append(pl)
                break
    return plates

# ------------------------------------------------------------------ main
def main():
    check_only = "--check-only" in sys.argv
    parts, cov, wh, t1, t2 = assemble()
    prox = proxies()
    rows = run_checks(parts, prox)
    pp = print_parts(parts, cov, wh, t1, t2)
    bed = np.array(p.BED)
    results = []
    for fn, (m, qty, orient, desc) in pp.items():
        ext = m.extents
        fits = bool(ext[2] <= bed[2] and ((ext[0] <= bed[0] and ext[1] <= bed[1]) or (ext[1] <= bed[0] and ext[0] <= bed[1])))
        solid = fn.startswith("mini_platform_spacer")
        g, hrs = estimate(m, solid)
        results.append(dict(file=fn, qty=qty, orientation=orient, desc=desc, watertight=bool(m.is_watertight),
                            winding_consistent=bool(m.is_winding_consistent), is_volume=bool(m.is_volume),
                            bodies=len(m.split(only_watertight=False)), volume_cm3=round(float(m.volume) / 1000, 2),
                            bbox_mm=[round(float(v), 2) for v in ext], fits_bed=fits, est_g_each=g, est_h_each=hrs))
    for r in results:
        rows.append(dict(check=f"STL {r['file']}: watertight, positive volume, one body, fits bed",
                         result="PASS" if (r["watertight"] and r["volume_cm3"] > 0 and r["is_volume"] and r["bodies"] == 1 and r["fits_bed"]) else "FAIL",
                         detail=f"bbox {r['bbox_mm']}, {r['volume_cm3']} cm3, bodies {r['bodies']}"))
    # tote mass estimate (printed walls ~solid + 20% floor infill) + ballast
    tote_g = [r for r in results if r["file"] == "mini_tote_T01.stl"][0]["est_g_each"]
    cov_g = [r for r in results if r["file"] == "mini_tote_ballast_cover.stl"][0]["est_g_each"]
    nx, ny, nc = p.BALLAST_WELLS; ballast = nx * ny * nc * p.COIN[2]
    total = tote_g + cov_g + ballast
    rows.append(dict(check="tote mass (ESTIMATE) >= 150 g target with ballast; printed-only shown for reference",
                     result="PASS" if total >= p.TOTE_MIN_MASS_G[1] else "FAIL",
                     detail=f"printed {tote_g:.0f} g + cover {cov_g:.0f} g + {nx * ny * nc} nickels {ballast:.0f} g = {total:.0f} g (MEASURE: weigh it)"))
    summary = dict(loadcell=p.LOADCELL, fit_clear=p.FIT_CLEAR, cart_mm=[round(L, 2), round(W, 2), round(ZD + p.HANDLE_H, 2)],
                   passed=sum(r["result"] == "PASS" for r in rows), failed=sum(r["result"] == "FAIL" for r in rows))
    if check_only:
        print(json.dumps(dict(summary=summary, rows=rows))); return 0 if summary["failed"] == 0 else 1
    # ---- write outputs
    sub = "" if p.LOADCELL == "TAL220B" else p.LOADCELL
    stl_dir = os.path.join(HERE, "stl", "mini", sub); prev_dir = os.path.join(HERE, "previews", "mini", sub)
    os.makedirs(stl_dir, exist_ok=True); os.makedirs(prev_dir, exist_ok=True)
    for f in glob.glob(os.path.join(stl_dir, "*.stl")): os.remove(f)
    for fn, (m, *_r) in pp.items():
        m.export(os.path.join(stl_dir, fn), file_type="stl")
    # reload check (what a slicer sees)
    for r in results:
        chk = trimesh.load(os.path.join(stl_dir, r["file"]))
        r["reloaded_watertight"] = bool(chk.is_watertight)
    if sub:   # variant build: keep only the parts that differ from the default (TAL220B) set
        for r in results:
            mine, base = os.path.join(stl_dir, r["file"]), os.path.join(HERE, "stl", "mini", r["file"])
            if os.path.exists(base) and open(mine, "rb").read() == open(base, "rb").read():
                os.remove(mine); r["same_as_default"] = True
    view = U(*parts.values())
    view.export(os.path.join(stl_dir, "mini_assembly_VIEW_ONLY.stl"), file_type="stl")
    # previews
    colors = dict(tub="#3b4350", deck="#c9ccd1", platform_S1="#e8e8e8", platform_S2="#e8e8e8", spacer_S1="#f0b429", spacer_S2="#f0b429",
                  tote_T01="#2f6fb3", tote_T02="#2f6fb3", cover_T01="#9fb7d6", cover_T02="#9fb7d6", handle="#3b4350")
    def colored(extra=True):
        out = [(m, colors.get(k, "#555555")) for k, m in parts.items()]
        if extra:
            for name, (a, kind) in prox.items():
                if kind == "board": out.append((aabb_mesh(a), "#2a8c4a"))
                elif kind == "hw" and name.startswith("bar_"): out.append((aabb_mesh(a), "#b0b6bd"))
                elif kind == "hw" and name.startswith("led_") and "legs" not in name: out.append((aabb_mesh(a), "#e03b3b"))
        return out
    tag = f"MINI DEMO CART - PROTOTYPE ({p.LOADCELL}, FIT_CLEAR {p.FIT_CLEAR:.2f} mm). No logos. Electronics = proxies"
    render(colored(), os.path.join(prev_dir, "mini_assembly_iso.png"), "StockTrace mini demo cart - PROTOTYPE", sub=tag)
    if not sub: render(colored(), os.path.join(prev_dir, "mini_assembly_front.png"), "Mini cart from the aisle (front): S1/T01 left, S2/T02 right, LEDs on the front strip", elev=12, azim=-90, sub=tag)
    if not sub: render(colored(), os.path.join(prev_dir, "mini_assembly_ports.png"), "Right end: Pi 5 USB-A/Ethernet + ESP32 micro-USB windows (keep 40 mm clear)", elev=14, azim=-20, sub=tag)
    # exploded
    ex = []
    lift = dict(tub=0, deck=40, platform_S1=80, platform_S2=80, spacer_S1=60, spacer_S2=60, tote_T01=130, tote_T02=130, cover_T01=110, cover_T02=110)
    for k, m in parts.items():
        dz = lift.get(k, 0)
        ex.append((mv(m, 0, 0, dz), colors.get(k, "#555555")))
    for name, (a, kind) in prox.items():
        if kind == "board": ex.append((aabb_mesh(a), "#2a8c4a"))
        if name.startswith("bar_"): ex.append((mv(aabb_mesh(a), 0, 0, 50), "#b0b6bd"))
    if not sub: render(ex, os.path.join(prev_dir, "mini_exploded.png"), "Exploded: tub (Pi 5, ESP32, 2x HX711 in layout A) / deck + bars / spacers / platforms / totes", elev=22, azim=-55, size=(12, 10), sub=tag)
    # inside view (deck hidden)
    inside = [(parts["tub"], "#3b4350")] + [(aabb_mesh(a), {"board": "#2a8c4a", "env": "#7fd1a0", "jack": "#d0d0d0"}.get(kind, "#999999"))
                                           for n, (a, kind) in prox.items() if kind in ("board", "jack") or n.startswith("pi_top")]
    if not sub: render(inside, os.path.join(prev_dir, "mini_bay_inside.png"), "Electronics bay, deck off: Pi 5 front-right, ESP32 on its 21 mm pedestal, HX711 S1/S2 left", elev=55, azim=-70, sub=tag)
    for fn, (m, qty, orient, desc) in pp.items():
        if sub and not os.path.exists(os.path.join(stl_dir, fn)): continue
        render([(m, "#4a7bb7")], os.path.join(prev_dir, fn.replace(".stl", ".png")), f"{fn}  (print x{qty}, {orient})", size=(8, 6))
    # plate layout (top view footprints)
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle
    items = []
    for fn, (m, qty, *_r) in pp.items():
        for k in range(qty): items.append((f"{fn.replace('mini_', '').replace('.stl', '')}" + (f" #{k + 1}" if qty > 1 else ""), float(m.extents[0]), float(m.extents[1])))
    plates = pack_plates(items, bed[:2])
    n = len(plates); fig, axs = plt.subplots(1, n, figsize=(5 * n, 5.4), dpi=100)
    axs = np.atleast_1d(axs)
    for i, (ax, pl) in enumerate(zip(axs, plates)):
        ax.add_patch(Rectangle((0, 0), bed[0], bed[1], fill=False, lw=2))
        for (name, x, y, w, h) in pl:
            ax.add_patch(Rectangle((x, y), w, h, alpha=0.5)); ax.text(x + w / 2, y + h / 2, name, ha="center", va="center", fontsize=7)
        ax.set_xlim(-5, bed[0] + 5); ax.set_ylim(-5, bed[1] + 5); ax.set_aspect("equal"); ax.set_title(f"plate {i + 1} ({bed[0]:g} x {bed[1]:g} bed, ASSUMPTION)", fontsize=9)
    fig.suptitle("Print plates (footprint rectangles, 5 mm gaps) - mini demo cart PROTOTYPE")
    plt.tight_layout(); fig.savefig(os.path.join(prev_dir, "mini_plate_layout.png")); plt.close(fig)
    man = dict(name="StockTrace mini demo cart - PROTOTYPE", loadcell=p.LOADCELL, units="mm", summary=summary, parts=results,
               plates=[[it[0] for it in pl] for pl in plates], checks=rows,
               params={k: dict(value=v["value"], status=v["status"], note=v["note"]) for k, v in p.PARAMS.items()})
    json.dump(man, open(os.path.join(stl_dir, "manifest.json"), "w"), indent=1, default=str)
    w = max(len(r["check"]) for r in rows)
    for r in rows: print(f"{r['result']:4s}  {r['check'][:110]:110s}  {r['detail'][:120]}")
    for r in results: print(f"{r['file']:36s} x{r['qty']}  bbox {r['bbox_mm']}  wt {r['watertight']}  fits {r['fits_bed']}  ~{r['est_g_each']} g  ~{r['est_h_each']} h")
    print(json.dumps(summary))
    return 0 if summary["failed"] == 0 else 1

if __name__ == "__main__":
    sys.exit(main())
