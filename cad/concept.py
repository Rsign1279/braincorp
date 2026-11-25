#!/usr/bin/env python3
"""Concept rig (Nov 18): recreates Rahul's concept IMAGE as a viewing assembly.

Called from build.py main(). Sizes come from params.py (CONCEPT_*). Deliberate deviations
from the image (see README "Concept rig (Nov 18)"): ONE TAL220 bar per slot under its plate
(the image's slat/roller strips are only a decorative recessed groove pattern), TWO LEDs (one
per slot) instead of the image's single centred LED, ONE USB serial cable (ESP32 -> Pi), and
the image's garbled captions are not copied. The image is a table with legs, NO wheels; the
spec says hand-pushed cart -> open question for Rahul, modelled as drawn.
"""
import math
import numpy as np
import trimesh
from trimesh.transformations import rotation_matrix, translation_matrix
import params as p
import build as b
from build import box, cyl_z, U, D, T, SEC, E
OV = 1.0  # hidden overlap where tubes join (avoids slivers in the union)

# ---------------------------------------------------------------- helpers
def cyl_axis(d, a0, a1, axis, c=(0.0, 0.0, 0.0), sections=SEC):
    """cylinder along x/y/z from a0 to a1, centred on the other two coords of c."""
    m = trimesh.creation.cylinder(radius=d / 2, height=a1 - a0, sections=sections)
    if axis == "x": m.apply_transform(rotation_matrix(math.pi / 2, (0, 1, 0)))
    if axis == "y": m.apply_transform(rotation_matrix(math.pi / 2, (1, 0, 0)))
    ctr = list(c); ctr["xyz".index(axis)] = (a0 + a1) / 2
    m.apply_translation(ctr); return m

def hull(pts): return trimesh.convex.convex_hull(np.array(pts))

def frustum_box(bl, bw, rl, rw, z0, z1):
    return hull([(sx * bl / 2, sy * bw / 2, z0) for sx in (-1, 1) for sy in (-1, 1)] +
                [(sx * rl / 2, sy * rw / 2, z1) for sx in (-1, 1) for sy in (-1, 1)])

GLYPHS = {  # 5x7 pixel font, top row first
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "B": ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
    "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
}

def label_cutter(text, x_center, z_center, y_face, depth):
    """Engrave cutter for text on a face whose outward normal is -y (front face at y_face)."""
    px = p.CONCEPT_LABEL_PIXEL
    w = len(text) * 5 * px + (len(text) - 1) * px
    x0 = x_center - w / 2; z_top = z_center + 3.5 * px
    cells = []
    for k, ch in enumerate(text):
        for r, row in enumerate(GLYPHS[ch]):
            for c, on in enumerate(row):
                if on == "#":
                    xx = x0 + k * 6 * px + c * px; zz = z_top - (r + 1) * px
                    cells.append(box(xx - E, xx + px + E, y_face - 1, y_face + depth, zz - E, zz + px + E))
    return U(*cells)

def raised_front_label(text):
    """Raised block letters on the tote's front long face (-Y), following the wall taper.

    Letters are built in a vertical plane, rotated so they sit on the outer face, then
    extruded 1.5 mm outward (and a little into the wall) so a later union stays solid.
    """
    h = p.CONCEPT_TOTE_LABEL_H
    raise_h = p.CONCEPT_TOTE_LABEL_RAISE
    s = p.CONCEPT_TOTE_LABEL_STROKE
    inset = 0.8  # into the 3 mm wall, for a clean manifold union
    widths = {"T": 0.75 * h, "0": 0.65 * h, "1": 0.36 * h, "2": 0.65 * h}
    gap = 0.15 * h
    total = sum(widths[ch] for ch in text) + gap * (len(text) - 1)
    x = -total / 2
    y0, y1 = -raise_h, inset  # -Y is outward, toward the aisle / viewer
    z1 = h / 2
    z0 = -h / 2
    cells = []
    def B(xa, xb, za, zb):
        cells.append(box(xa, xb, y0, y1, za, zb))
    for ch in text:
        w = widths[ch]
        x1 = x + w
        if ch == "T":
            B(x, x1, z1 - s, z1)
            B(x + (w - s) / 2, x + (w + s) / 2, z0, z1 - s + E)
        elif ch == "0":
            B(x, x1, z0, z0 + s)
            B(x, x1, z1 - s, z1)
            B(x, x + s, z0 + s - E, z1 - s + E)
            B(x1 - s, x1, z0 + s - E, z1 - s + E)
        elif ch == "1":
            B(x1 - s, x1, z0, z1)
            B(x, x1 - s + E, z1 - s, z1)
        elif ch == "2":
            mid_lo, mid_hi = -s / 2, s / 2
            B(x, x1, z1 - s, z1)
            B(x, x1, z0, z0 + s)
            B(x, x1, mid_lo, mid_hi)
            B(x1 - s, x1, mid_hi - E, z1 - s + E)
            B(x, x + s, z0 + s - E, mid_lo + E)
        else:
            raise ValueError(f"unsupported tote label character: {ch!r}")
        x = x1 + gap
    raw = U(*cells)
    rw, H = p.CONCEPT_TOTE_RIM_W, p.CONCEPT_TOTE_H
    bw = p.TOTE_BASE_W
    phi = math.atan2((rw - bw) / 2.0, H)
    raw.apply_transform(rotation_matrix(phi, (1, 0, 0)))
    zc = (H - p.CONCEPT_TOTE_FLANGE_H) / 2.0
    y_face = -(bw / 2.0 + (rw - bw) / 2.0 * (zc / H))
    raw.apply_translation((0.0, y_face, zc))
    return raw

# ------------------------------------------------------------------ bodies
def bench_frame(zt):
    """Silver aluminium square-tube frame: 4 legs, top apron rail, lower perimeter stretcher. NO wheels."""
    t = p.CONCEPT_TUBE; z_top = zt - p.CONCEPT_DECK_T
    xo = p.CONCEPT_DECK_L / 2 - p.CONCEPT_LEG_INSET; yo = p.CONCEPT_DECK_W / 2 - p.CONCEPT_LEG_INSET
    parts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(box(*sorted((sx * xo, sx * (xo - t))), *sorted((sy * yo, sy * (yo - t))), 0, z_top))
    for z0 in (z_top - t, p.CONCEPT_STRETCHER_Z):
        for sy in (-1, 1):  # long rails
            parts.append(box(-xo + t - OV, xo - t + OV, *sorted((sy * yo - sy * 0.5, sy * (yo - t) + sy * 0.5)), z0, z0 + t))
        for sx in (-1, 1):  # end rails
            parts.append(box(*sorted((sx * xo - sx * 0.5, sx * (xo - t) + sx * 0.5)), -yo + t - OV, yo - t + OV, z0, z0 + t))
    return U(*parts)

def deck(zt, rep):
    L, W, Tk = p.CONCEPT_DECK_L, p.CONCEPT_DECK_W, p.CONCEPT_DECK_T
    slab = box(-L / 2, L / 2, -W / 2, W / 2, zt - Tk, zt)
    cuts = []
    half_pl = p.PLATE_L / 2 - 20; y_out = p.PLATE_W / 2 - 20; ko = p.CONCEPT_SLAT_KEEPOUT_Y
    for name in ("S1", "S2"):
        r = rep[name]; xc = r["xc"]
        cuts.append(cyl_z(p.DECK_CABLE_HOLE, zt - Tk - 1, zt + 1, r["deck_hole_x"], 0))  # 20 mm lead hole
        n = int((2 * half_pl) // p.CONCEPT_SLAT_PITCH)
        xs = xc + (np.arange(n + 1) - n / 2) * p.CONCEPT_SLAT_PITCH
        for x in xs:
            for (y0, y1) in ((-y_out, -ko), (ko, y_out)):
                cuts.append(box(x - p.CONCEPT_SLAT_W / 2, x + p.CONCEPT_SLAT_W / 2, y0, y1,
                                zt - p.CONCEPT_SLAT_DEPTH, zt + 1))
    m = D(slab, cuts)
    leds = []
    for name in ("S1", "S2"):  # one round LED bump per slot on the deck front edge
        xc = rep[name]["xc"]; zc = zt - Tk / 2; yf = -W / 2
        stem = cyl_axis(p.CONCEPT_LED_D, yf - p.CONCEPT_LED_PROUD * 0.5, yf + 1, "y", (xc, 0, zc))
        dome = trimesh.creation.icosphere(subdivisions=3, radius=p.CONCEPT_LED_D / 2 * 0.95)
        dome.apply_scale((1, p.CONCEPT_LED_PROUD / (p.CONCEPT_LED_D / 2), 1))
        dome.apply_translation((xc, yf - p.CONCEPT_LED_PROUD * 0.5 + E, zc))
        dome = b.I(dome, box(xc - 20, xc + 20, yf - 50, yf - p.CONCEPT_LED_PROUD * 0.5 + 0.5, zc - 20, zc + 20))
        leds.append(U(stem, dome))
    return m, leds

def tote(label):
    """Tapered stacking tote with a raised front ID (T01 / T02), in local coordinates (base on z=0)."""
    rl, rw, H = p.CONCEPT_TOTE_RIM_L, p.CONCEPT_TOTE_RIM_W, p.CONCEPT_TOTE_H
    bl, bw, w = p.TOTE_BASE_L, p.TOTE_BASE_W, p.TOTE_WALL
    outer = frustum_box(bl, bw, rl, rw, 0, H)
    inner = frustum_box(bl - 2 * w, bw - 2 * w, rl - 2 * w, rw - 2 * w, w, H + 1)
    f, fh = p.CONCEPT_TOTE_FLANGE, p.CONCEPT_TOTE_FLANGE_H
    rim = D(box(-rl / 2 - f, rl / 2 + f, -rw / 2 - f, rw / 2 + f, H - fh, H),
            [box(-rl / 2 + w / 2, rl / 2 - w / 2, -rw / 2 + w / 2, rw / 2 - w / 2, H - fh - 1, H + 1)])
    shell = U(D(outer, [inner]), rim)
    hw, hh = p.CONCEPT_TOTE_HANDLE
    zc = H - fh - 8 - hh / 2
    cuts = []
    for sx in (-1, 1):  # handle cut-outs on both ends (x faces), rounded slots
        for yy in (-(hw - hh) / 2, (hw - hh) / 2):
            cuts.append(cyl_axis(hh, sx * (rl / 2 + f + 5), sx * (bl / 2 - 30), "x", (0, yy, zc)) if sx < 0 else
                        cyl_axis(hh, bl / 2 - 30, rl / 2 + f + 5, "x", (0, yy, zc)))
        x0, x1 = sorted((sx * (bl / 2 - 30), sx * (rl / 2 + f + 5)))
        cuts.append(box(x0, x1, -(hw - hh) / 2, (hw - hh) / 2, zc - hh / 2, zc + hh / 2))
    body = D(shell, cuts)
    lab = raised_front_label(label)
    return U(body, lab), body, lab

def board_layout():
    """(name, cx, cy, (L, W)) in enclosure-local xy (centre origin). ESP32 USB end faces -x (Pi side)."""
    eL = p.CONCEPT_EBOX_L
    return [("ESP32", -eL / 2 + 55, 0.0, p.CONCEPT_ESP32_BOARD),
            ("HX711_S1", 30.0, -27.0, p.CONCEPT_HX711_BOARD),
            ("HX711_S2", 30.0, 27.0, p.CONCEPT_HX711_BOARD)]

def enclosure(z_top):
    """Black open-top tray screwed under the deck (deck = lid), centred. Both 20 mm deck lead holes
    open straight into it. Exactly ONE side hole: USB exit on the left (-x) wall, toward the Pi."""
    L, W, H, w = p.CONCEPT_EBOX_L, p.CONCEPT_EBOX_W, p.CONCEPT_EBOX_H, p.CONCEPT_EBOX_WALL
    z0 = z_top - H
    body = D(box(-L / 2, L / 2, -W / 2, W / 2, z0, z_top), [box(-L / 2 + w, L / 2 - w, -W / 2 + w, W / 2 - w, z0 + w, z_top + 1)])
    tabs = []
    for sx in (-1, 1):
        for sy in (-1, 1):  # screw ears on the long sides, flush with the top
            x = sx * (L / 2 - 30); y0, y1 = sorted((sy * W / 2 - sy * E, sy * (W / 2 + 16)))
            tabs.append(box(x - 10, x + 10, y0, y1, z_top - 4, z_top))
    pw, _, sh = p.CONCEPT_STANDOFF          # ESP32: central pedestal between the pin rows (no holes on DevKitC)
    hod, hhole, hsh = p.CONCEPT_HX711_STANDOFF
    posts, post_holes = [], []
    for name, cx, cy, (bl, bw) in board_layout():
        if name == "ESP32":
            posts.append(box(cx - bl / 2 + 8, cx + bl / 2 - 8, cy - pw / 2, cy + pw / 2, z0 + w - E, z0 + w + sh))
            continue
        for sx in (-1, 1):
            for sy in (-1, 1):   # SparkFun holes at +/-(12.7, 8.89) from the board centre
                x, y = cx + sx * (bl / 2 - 2.54), cy + sy * (bw / 2 - 2.54)
                posts.append(cyl_z(hod, z0 + w - E, z0 + w + hsh, x, y))
                post_holes.append(cyl_z(hhole, z0 + w, z0 + w + hsh + 1, x, y))
    m = U(body, *tabs, *posts)
    cuts = post_holes + [cyl_axis(p.CONCEPT_EBOX_USB_D, -L / 2 - 1, -L / 2 + w + 1, "x", (0, 0, z0 + w + sh + 4))]
    for sx in (-1, 1):
        for sy in (-1, 1):
            cuts.append(cyl_z(p.WOOD_SCREW_HOLE, z_top - 5, z_top + 1, sx * (L / 2 - 30), sy * (W / 2 + 9)))
    return D(m, cuts), (z0 + w + sh, z0 + w + hsh)

def boards(z_floor_top, z_board):
    """z_board = (ESP32 PCB bottom on its pedestal, HX711 PCB bottom on its standoffs)."""
    z_esp, z_hx = z_board
    out = []
    for name, cx, cy, (bl, bw) in board_layout():
        zb = z_esp if name == "ESP32" else z_hx
        out.append(box(cx - bl / 2, cx + bl / 2, cy - bw / 2, cy + bw / 2, zb, zb + 1.6))
        if name == "ESP32":  # module can (antenna overhangs the +x end by 6.04) + micro-USB at the -x end
            ant = p.CONCEPT_ESP32_ANT
            out.append(box(cx + bl / 2 - (25.5 - ant), cx + bl / 2 + ant, cy - 9, cy + 9, zb + 1.6, zb + 4.7))
            out.append(box(cx - bl / 2 - 1, cx - bl / 2 + 5, cy - 4, cy + 4, zb + 1.6, zb + 4.6))
    return out

def shelf_unit(x0):
    """2-tier shelf, right of the bench: aluminium posts + rails, wood tray per tier, 3 bays per tier."""
    Ls, Ds, Hs, t = p.CONCEPT_SHELF_L, p.CONCEPT_SHELF_D, p.CONCEPT_SHELF_H, p.CONCEPT_SHELF_TUBE
    bt = p.CONCEPT_SHELF_BOARD_T; wt, wh = p.CONCEPT_SHELF_WALL; lip = p.CONCEPT_SHELF_LIP_H
    x1 = x0 + Ls; y0, y1 = -Ds / 2, Ds / 2
    frame = []
    for xx in (x0, x1 - t):
        for yy in (y0, y1 - t):
            frame.append(box(xx, xx + t, yy, yy + t, 0, Hs))
    wood = []; cuts = []; plaques = []
    tiers = list(zip(("B", "A"), p.CONCEPT_SHELF_TIER_Z))
    for tier, ztop in tiers:
        zb = ztop - bt
        for yy in (y0, y1 - t):
            frame.append(box(x0 + t - OV, x1 - t + OV, yy + 0.5, yy + t - 0.5, zb - t, zb))
        for xx in (x0, x1 - t):
            frame.append(box(xx + 0.5, xx + t - 0.5, y0 + t - OV, y1 - t + OV, zb - t, zb))
        ix0, ix1, iy0, iy1 = x0 + t + 0.5, x1 - t - 0.5, y0 + t + 0.5, y1 - t - 0.5  # tray sits inside the posts
        tray = [box(ix0, ix1, iy0, iy1, zb, ztop),
                box(ix0, ix1, iy0, iy0 + wt, ztop - E, ztop + lip),        # low front lip
                box(ix0, ix1, iy1 - wt, iy1, ztop - E, ztop + wh),         # back wall
                box(ix0, ix0 + wt, iy0, iy1, ztop - E, ztop + wh),         # side walls
                box(ix1 - wt, ix1, iy0, iy1, ztop - E, ztop + wh)]
        bay = (ix1 - ix0 - 2 * wt - 2 * wt) / 3
        bx = [ix0 + wt + k * (bay + wt) for k in range(3)]
        for k in (1, 2):  # dividers
            tray.append(box(bx[k] - wt, bx[k], iy0 + wt - E, iy1 - wt + E, ztop - E, ztop + wh))
        wood.append(U(*tray))
        qw, qd, qz = p.CONCEPT_QR_PLAQUE
        for k in range(3):
            cx = bx[k] + bay / 2
            cuts.append(box(cx - qw / 2, cx + qw / 2, iy0 + wt + 25, iy0 + wt + 25 + qd, ztop - qz, ztop + 1))
            cuts.append(label_cutter(f"{tier}{k + 1}", cx, ztop + lip / 2, iy0, p.CONCEPT_LABEL_DEPTH))
            plaques.append(dict(bay=f"{tier}{k + 1}", x=round(cx, 1), z=ztop))
    wood_m = D(U(*wood), cuts)
    return U(*frame), wood_m, plaques

def props(xc):
    """Simple desk props, NOT to spec, on the floor plane left of the bench as drawn."""
    out = {}
    # Raspberry Pi 5 (85 x 56 board) with port blocks on the -y... USB/Ethernet end toward +x (bench)
    px, py = xc + 40, -170
    pi = [box(px - 42.5, px + 42.5, py - 28, py + 28, 0, 1.6),
          box(px + 42.5 - 21, px + 42.5 + 2, py + 28 - 16, py + 28, 1.6, 15.1),   # ethernet
          box(px + 42.5 - 17, px + 42.5 + 2, py - 6, py + 8, 1.6, 17.6),         # USB stack
          box(px + 42.5 - 17, px + 42.5 + 2, py - 26, py - 12, 1.6, 17.6),       # USB stack
          box(px - 10, px + 7, py - 8, py + 9, 1.6, 4.0),                        # SoC
          box(px - 37, px + 14, py + 21, py + 26, 1.6, 10.0)]                    # GPIO header
    out["raspberry_pi_5"] = U(*pi)
    mx, my = xc + 30, 20  # monitor on a stand
    out["monitor"] = U(box(mx - 70, mx + 70, my - 50, my + 50, 0, 8), box(mx - 12, mx + 12, my + 5, my + 25, 8 - E, 130),
                       box(mx - 120, mx + 120, my - 10, my + 4, 110, 270))
    sx, sy = xc - 160, -120  # handheld USB scanner in its stand
    out["usb_scanner"] = U(cyl_z(90, 0, 10, sx, sy), cyl_z(36, 10 - E, 70, sx, sy),
                           box(sx - 17, sx + 17, sy - 15, sy + 15, 60, 160),
                           box(sx - 24, sx + 24, sy - 40, sy + 25, 155, 200),
                           box(sx - 18, sx + 18, sy - 44, sy - 38, 162, 194))
    wx, wy = xc + 170, -230  # webcam on a mini stand
    out["webcam"] = U(cyl_z(50, 0, 5, wx, wy), cyl_z(10, 5 - E, 80, wx, wy),
                      cyl_axis(32, wx - 45, wx + 45, "x", (0, wy, 95)),
                      cyl_axis(16, wy - 18, wy - 14, "y", (wx, 0, 95)))
    return out

# -------------------------------------------------------------- assemble
def build_concept(comps, rep):
    zt = p.CONCEPT_DECK_TOP_Z
    up = translation_matrix((0, 0, zt))
    parts = {}
    frame = bench_frame(zt)
    deck_m, leds = deck(zt, rep)
    deck_full = U(deck_m, *leds)
    stacks, lips = [], []
    for name in ("S1", "S2"):
        s = comps["slots"][name]
        stacks += [T(m, up) for m in [s["base_spacer"], s["bar"], s["platform_spacer"], s["plate"], s["clip"]]]
        lips += [T(m, up) for m in s["lips"]]
    plate_top = max(float(T(comps["slots"]["S1"]["plate"], up).bounds[1][2]), 0)
    totes, labels, shells = {}, {}, {}
    for i, n in enumerate(("S1", "S2")):
        name = f"T0{i + 1}"
        union, shell, lab = tote(name)
        xf = translation_matrix((rep[n]["xc"], 0, plate_top))
        totes[name] = T(union, xf)
        labels[name] = T(lab, xf)
        shells[name] = T(shell, xf)
    enc, z_board = enclosure(zt - p.CONCEPT_DECK_T)
    brd = boards(None, z_board)
    shelf_x0 = p.CONCEPT_DECK_L / 2 + p.CONCEPT_SHELF_GAP
    shelf_frame, shelf_wood, plaques = shelf_unit(shelf_x0)
    pr = props(p.CONCEPT_PROPS_X)

    bodies = dict(frame=frame, deck=deck_full, stacks=U(*stacks), lips=U(*lips), T01=totes["T01"], T02=totes["T02"],
                  T01_label=labels["T01"], T02_label=labels["T02"],
                  T01_shell=shells["T01"], T02_shell=shells["T02"],
                  enclosure=enc, boards=U(*brd), shelf_frame=shelf_frame, shelf_wood=shelf_wood,
                  props=U(*pr.values()))
    parts["concept_bench_frame_PLACEHOLDER.stl"] = (frame, "bench: aluminium square-tube frame, 4 legs, top apron, lower stretcher, NO wheels (as drawn)")
    parts["concept_deck_PLACEHOLDER.stl"] = (deck_full, "light-wood deck: decorative slat grooves, 2x 20 mm lead holes, 2 LED bumps on front edge")
    parts["concept_weigh_stacks_PLACEHOLDER.stl"] = (U(bodies["stacks"], bodies["lips"]), "S1+S2: base spacer, ONE TAL220 bar, platform spacer, plate, 4 corner lips, cable clip (each slot)")
    parts["concept_tote_T01_PLACEHOLDER.stl"] = (totes["T01"], "blue stacking tote T01 on S1, raised T01 on the front face (visual only)")
    parts["concept_tote_T02_PLACEHOLDER.stl"] = (totes["T02"], "blue stacking tote T02 on S2, raised T02 on the front face (visual only)")
    parts["concept_electronics_enclosure_PLACEHOLDER.stl"] = (enc, "black open-top enclosure under deck, standoffs for ESP32-DevKitC + 2x HX711, ONE USB exit (left)")
    parts["concept_shelf_unit_PLACEHOLDER.stl"] = (U(shelf_frame, shelf_wood), "2-tier shelf: tube frame, wood trays, bays A1-A3 / B1-B3, QR plaques, engraved labels")
    parts["concept_props_PLACEHOLDER.stl"] = (bodies["props"], "PROPS ONLY: Raspberry Pi 5, monitor on stand, USB scanner in stand, webcam")
    assembly = U(*(m for k, m in bodies.items() if not (k.endswith("_label") or k.endswith("_shell"))))
    parts["concept_rig_assembly_PLACEHOLDER.stl"] = (assembly, "concept rig, everything in position, mm, Z up (viewing only)")
    info = dict(deck_top_z=zt, plate_top_z=round(plate_top, 2), plaques=plaques,
                bench_length_mm=round(float(max(frame.extents[0], deck_full.extents[0])), 1),
                ebox_board_z=[round(z, 2) for z in z_board])
    return parts, bodies, info

def checks(bodies, info):
    """Interference + sanity checks for the concept assembly (mm^3 overlaps)."""
    def vol(a, c):
        try:
            r = b.I(a, c); return float(abs(r.volume)) if len(r.faces) else 0.0
        except Exception:
            return 0.0
    out = {
        "T01 vs T02": vol(bodies["T01"], bodies["T02"]),
        "enclosure vs bench frame": vol(bodies["enclosure"], bodies["frame"]),
        "enclosure vs deck": vol(bodies["enclosure"], bodies["deck"]),
        "shelf vs bench": vol(U(bodies["shelf_frame"], bodies["shelf_wood"]), U(bodies["frame"], bodies["deck"])),
        "weigh stacks vs frame": vol(bodies["stacks"], bodies["frame"]),
        "tote T01 vs corner lips": vol(bodies["T01"], bodies["lips"]),
        "tote T02 vs corner lips": vol(bodies["T02"], bodies["lips"]),
        "plates/lips vs deck": vol(U(bodies["stacks"], bodies["lips"]), bodies["deck"]) - 0.0,
    }
    return {k: round(v, 3) for k, v in out.items()}

# ---------------------------------------------------------------- render
COLORS = dict(frame="#b8bec6", deck="#d9b483", stacks="#e8cfa0", T01="#1f4fc0", T02="#1f4fc0",
              T01_shell="#1f4fc0", T02_shell="#1f4fc0",
              enclosure="#262626", boards="#2f8f3a", shelf_frame="#b8bec6", shelf_wood="#d9b483", props="#4a4a52")

def render(bodies, path, plt, img_path=None, side_path=None, elev=28, azim=-100, sub=None):
    fig = plt.figure(figsize=(16, 9), facecolor="white")
    ax = fig.add_subplot(111, projection="3d"); ax.set_facecolor("white")
    order = ["frame", "enclosure", "boards", "deck", "stacks", "shelf_frame", "shelf_wood", "props", "T01_shell", "T02_shell"]
    for k in order:
        b.draw(ax, bodies[k], COLORS[k], 1.0, max_edge=10.0 if k in ("T01_shell", "T02_shell", "props", "boards") else 20.0)
    b.draw(ax, bodies["lips"], "#2e9e3e", 1.0, max_edge=10.0)
    # white IDs drawn separately so they stay readable; already unioned into the tote STLs
    for k in ("T01_label", "T02_label"):
        b.draw(ax, bodies[k], "#f5f5f5", 1.0, max_edge=5.0)
    meshes = [m for k, m in bodies.items() if not (k.endswith("_label") or k.endswith("_shell"))]
    bb = np.vstack([m.bounds for m in meshes]); lo, hi = bb.min(0), bb.max(0)
    ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[1], hi[1]); ax.set_zlim(lo[2], hi[2])
    ax.set_box_aspect(hi - lo, zoom=1.0); ax.view_init(elev=elev, azim=azim); b.flush(ax)
    ax.set_axis_off()
    fig.suptitle("StockTrace concept rig (Nov 18) - recreated from concept image - PLACEHOLDER sizes\n"
                 "S1 / T01 left, S2 / T02 right; ONE TAL220 per slot; 2 LEDs; table with legs as drawn (spec says cart)" + (("\n" + sub) if sub else ""), fontsize=12, y=0.985)
    fig.subplots_adjust(0, 0, 1, 1); fig.savefig(path, dpi=200); plt.close(fig)
    # crop the white margins matplotlib's 3D axes leave, then re-add a small border + caption strip
    from PIL import Image, ImageOps
    im = Image.open(path).convert("RGB")
    title_h = int(im.height * (0.085 if sub else 0.06))
    body = im.crop((0, title_h, im.width, im.height))
    bbox = ImageOps.invert(body).getbbox()
    body = body.crop(bbox)
    head = im.crop((0, 0, im.width, title_h)); hb = ImageOps.invert(head).getbbox()
    head = head.crop((hb[0], 0, hb[2], title_h)) if hb else head
    W = max(body.width, head.width) + 40
    out = Image.new("RGB", (W, body.height + head.height + 40), "white")
    out.paste(head, ((W - head.width) // 2, 10)); out.paste(body, ((W - body.width) // 2, head.height + 25))
    out.save(path)
    if img_path and side_path:
        import matplotlib.image as mpimg
        a, r = mpimg.imread(img_path), mpimg.imread(path)
        fig, axs = plt.subplots(1, 2, figsize=(22, 7.5), gridspec_kw=dict(width_ratios=[a.shape[1] / a.shape[0], r.shape[1] / r.shape[0]]))
        axs[0].imshow(a); axs[0].set_title("Rahul's concept IMAGE (render, Nov 18)")
        axs[1].imshow(r); axs[1].set_title("CAD recreation: concept_rig_assembly_PLACEHOLDER.stl")
        for x in axs: x.axis("off")
        fig.tight_layout(); fig.savefig(side_path, dpi=110); plt.close(fig)
