#!/usr/bin/env python3
"""Build every StockTrace cradle STL + PNG preview from params.py.  Run: ./cad/build.sh"""
import json, math, os, sys, glob
import numpy as np
import trimesh
from trimesh.transformations import rotation_matrix, translation_matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import params as p

STL_DIR = os.path.join(HERE, "stl"); PREV_DIR = os.path.join(HERE, "previews")
SEC = 64
E = 0.01  # overlap epsilon for clean booleans

# ------------------------------------------------------------- primitives
def box(x0, x1, y0, y1, z0, z1):
    m = trimesh.creation.box(extents=(x1 - x0, y1 - y0, z1 - z0))
    m.apply_translation(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); return m

def cyl_z(d, z0, z1, x=0.0, y=0.0):
    m = trimesh.creation.cylinder(radius=d / 2, height=z1 - z0, sections=SEC)
    m.apply_translation((x, y, (z0 + z1) / 2)); return m

def frustum_z(d0, z0, d1, z1, x=0.0, y=0.0):
    a = np.linspace(0, 2 * math.pi, SEC, endpoint=False)
    pts = [(x + d0 / 2 * math.cos(t), y + d0 / 2 * math.sin(t), z0) for t in a] + \
          [(x + d1 / 2 * math.cos(t), y + d1 / 2 * math.sin(t), z1) for t in a]
    return trimesh.convex.convex_hull(np.array(pts))

def csk_hole_z(hole_d, csk_d, z_bot, z_top, x, y):
    """through hole with 90-deg countersink opening at z_top"""
    depth = (csk_d - hole_d) / 2
    return [cyl_z(hole_d, z_bot - 1, z_top + 1, x, y),
            frustum_z(hole_d, z_top - depth, csk_d, z_top + E, x, y),
            cyl_z(csk_d, z_top, z_top + 1, x, y)]

def U(*ms): return trimesh.boolean.union([m for m in ms], engine="manifold")
def D(a, cutters): return trimesh.boolean.difference([a] + list(cutters), engine="manifold")
def I(a, b): return trimesh.boolean.intersection([a, b], engine="manifold")

def T(m, mat):
    m = m.copy(); m.apply_transform(mat); return m

def floor(m):
    m = m.copy(); m.apply_translation((0, 0, -m.bounds[0][2])); return m

# ------------------------------------------------------------------ parts
def spacer_len(cell):
    return max(p.SPACER_MIN_LEN, max(cell["holes_from_end"]) + p.SPACER_END_MARGIN)

def loadcell_spacer(cell, thread):
    """Local frame: bar end at x=0, bar runs +x; bottom face z=0; bar channel on top.
    Base spacer: bottom on deck. Platform spacer: same part flipped, bottom on plate underside."""
    Ls, W, H = spacer_len(cell), p.SPACER_W, p.SPACER_BODY_H
    body = box(0, Ls, -W / 2, W / 2, 0, H)
    cw = cell["W"] + p.SPACER_CHANNEL_CLEAR
    cut = [box(-1, Ls + 1, -cw / 2, cw / 2, H - p.SPACER_CHANNEL_DEPTH, H + 1)]
    cb_d, cb_h = p.CBORE[thread]
    for hx in cell["holes_from_end"]:
        cut += [cyl_z(p.CLEARANCE[thread], -1, H + 1, hx, 0), cyl_z(cb_d, -1, cb_h, hx, 0)]
    sy = W / 2 - 6.0
    for sx in (Ls * 0.25, Ls * 0.75):
        for yy in (-sy, sy):
            cut += csk_hole_z(p.WOOD_SCREW_HOLE, p.WOOD_SCREW_CSK, 0, H, sx, yy)
    return D(body, cut)

def lip_chamfer_prism(axis_len, along_x):
    c, Wl, H = p.LIP_CHAMFER, p.LIP_WALL, p.LIP_H
    # triangle in (inner-coord, z): removes the inner top edge
    tri = [(Wl - c, H + E), (Wl + E, H - c), (Wl + E, H + E)]
    pts = []
    for s in (-1, axis_len + 1):
        for (u, z) in tri:
            pts.append((s, u, z) if along_x else (u, s, z))
    return trimesh.convex.convex_hull(np.array(pts))

def tote_corner_lip():
    """Corner at origin; walls along +x and +y; tote sits in the +x,+y quadrant beyond the walls."""
    L, Wl, H = p.LIP_LEG, p.LIP_WALL, p.LIP_H
    body = U(box(0, L, 0, Wl, 0, H), box(0, Wl, 0, L, 0, H))
    cut = [lip_chamfer_prism(L, True), lip_chamfer_prism(L, False)]
    for (x, y) in ((L - 10, Wl / 2), (Wl / 2, L - 10)):
        cut += [cyl_z(p.SMALL_SCREW_HOLE, -1, H + 1, x, y), cyl_z(p.LIP_CBORE_D, p.LIP_SCREW_SEAT, H + 1, x, y)]
    return D(body, cut)

def cable_clip_installed():
    """Cable runs along y, lying on the deck (z=0); clip presses it down."""
    r = p.CABLE_OD / 2; depth = p.CABLE_OD - p.CLIP_SQUEEZE
    hw = r + p.CLIP_WALL; Lc = p.CLIP_L
    body = U(box(-hw, hw, 0, Lc, 0, depth + p.CLIP_WALL),
             box(-hw - p.CLIP_TAB, hw + p.CLIP_TAB, 0, Lc, 0, p.CLIP_TAB_T))
    ch = trimesh.creation.cylinder(radius=r, height=Lc + 2, sections=SEC)
    ch.apply_transform(rotation_matrix(math.pi / 2, (1, 0, 0)))
    ch.apply_translation((0, Lc / 2, depth - r))
    cut = [ch, box(-r, r, -1, Lc + 1, -1, depth - r)]  # open the underside to full cable width
    for xx in (-hw - p.CLIP_TAB / 2, hw + p.CLIP_TAB / 2):
        cut += csk_hole_z(p.SMALL_SCREW_HOLE, p.SMALL_SCREW_CSK, 0, p.CLIP_TAB_T, xx, Lc / 2)
    return D(body, cut)

def strap_profile_dims():
    Wi = p.EBOX_W + p.STRAP_CLEAR; Hi = p.EBOX_H + p.STRAP_CLEAR; t = p.STRAP_T
    return Wi, Hi, t

def ebox_strap_print():
    """Printed lying on its side: profile in XY (y=0 bottom hooks, y_max top flange), extruded in z."""
    Wi, Hi, t = strap_profile_dims(); Fl, Hk, Z = p.STRAP_FLANGE, p.STRAP_HOOK, p.STRAP_W
    parts = []
    for s in (-1, 1):
        parts.append(box(*sorted((s * Wi / 2, s * (Wi / 2 + t))), 0, 2 * t + Hi, 0, Z))          # leg
        parts.append(box(*sorted((s * (Wi / 2 - Hk), s * (Wi / 2 + E))), 0, t, 0, Z))            # hook
        parts.append(box(*sorted((s * Wi / 2, s * (Wi / 2 + t + Fl))), t + Hi, 2 * t + Hi, 0, Z))  # flange
    body = U(*parts)
    cut = []
    for s in (-1, 1):
        x = s * (Wi / 2 + t + Fl / 2)
        h = trimesh.creation.cylinder(radius=p.WOOD_SCREW_HOLE / 2, height=2 * t + 2, sections=SEC)
        h.apply_transform(rotation_matrix(math.pi / 2, (1, 0, 0)))
        h.apply_translation((x, t + Hi + t / 2, Z / 2)); cut.append(h)
    return D(body, cut)

def plate_pilots():
    """(x,y) pilot positions in plate-local frame (centre origin)."""
    pts = []
    ix, iy = p.TOTE_BASE_L / 2 + p.TOTE_CLEAR, p.TOTE_BASE_W / 2 + p.TOTE_CLEAR
    L, Wl = p.LIP_LEG, p.LIP_WALL
    for sx in (-1, 1):
        for sy in (-1, 1):
            # lip local holes (L-10, Wl/2) & (Wl/2, L-10); lip local origin = outer corner
            ox, oy = sx * (ix + Wl), sy * (iy + Wl)
            for (lx, ly) in ((L - 10, Wl / 2), (Wl / 2, L - 10)):
                pts.append((ox - sx * lx, oy - sy * ly))
    return pts

def platform_plate(spacer_screws_xy=()):
    m = box(-p.PLATE_L / 2, p.PLATE_L / 2, -p.PLATE_W / 2, p.PLATE_W / 2, 0, p.PLATE_T)
    cut = [cyl_z(p.PILOT_HOLE, -1, p.PLATE_T + 1, x, y) for (x, y) in list(plate_pilots()) + list(spacer_screws_xy)]
    return D(m, cut)

def tote_shell():
    def hull(bl, bw, rl, rw, z0, z1):
        pts = [(sx * bl / 2, sy * bw / 2, z0) for sx in (-1, 1) for sy in (-1, 1)] + \
              [(sx * rl / 2, sy * rw / 2, z1) for sx in (-1, 1) for sy in (-1, 1)]
        return trimesh.convex.convex_hull(np.array(pts))
    w = p.TOTE_WALL
    outer = hull(p.TOTE_BASE_L, p.TOTE_BASE_W, p.TOTE_RIM_L, p.TOTE_RIM_W, 0, p.TOTE_H)
    inner = hull(p.TOTE_BASE_L - 2 * w, p.TOTE_BASE_W - 2 * w, p.TOTE_RIM_L - 2 * w, p.TOTE_RIM_W - 2 * w, w, p.TOTE_H + 1)
    return D(outer, [inner])

# --------------------------------------------------------------- assembly
def mirror_x():
    m = np.eye(4); m[0, 0] = -1; return m

def flip_z():
    return rotation_matrix(math.pi, (1, 0, 0))  # also mirrors y, part is y-symmetric

def build_assembly(cell):
    Lb, Hb = cell["L"], cell["H"]
    Ls = spacer_len(cell); G = p.FLEX_GAP
    z_bar0 = G; z_bar1 = G + Hb
    z_plate0 = z_bar1 - p.SPACER_CHANNEL_DEPTH + p.SPACER_BODY_H
    z_plate1 = z_plate0 + p.PLATE_T
    xc_abs = p.PLATE_L / 2 + p.SLOT_GAP / 2
    comps = {"deck": [], "slots": {}}
    base_sp = loadcell_spacer(cell, cell["fixed_end_thread"])
    plat_sp = loadcell_spacer(cell, cell["free_end_thread"])
    lip = tote_corner_lip(); clip = cable_clip_installed(); tote = tote_shell()
    deck = box(-p.DECK_L / 2, p.DECK_L / 2, -p.DECK_W / 2, p.DECK_W / 2, -p.DECK_T, 0)
    deck_cuts = []
    report = {}
    for name, sgn in (("S1", -1), ("S2", 1)):
        xc = sgn * xc_abs
        # cable (fixed) end points toward cart centre
        cable_end_x = xc - sgn * Lb / 2; free_end_x = xc + sgn * Lb / 2
        d_in = sgn  # direction from cable end into bar
        # base spacer: local +x must point into the bar (direction d_in)
        mb = translation_matrix((cable_end_x, 0, 0)) @ (np.eye(4) if d_in > 0 else mirror_x())
        bsp = T(base_sp, mb)
        # platform spacer: flipped, top face (channel) down onto bar top
        d_in2 = -sgn
        mp = translation_matrix((free_end_x, 0, z_plate0)) @ (np.eye(4) if d_in2 > 0 else mirror_x()) @ flip_z()
        psp = T(plat_sp, mp)
        bar = box(min(cable_end_x, free_end_x), max(cable_end_x, free_end_x), -cell["W"] / 2, cell["W"] / 2, z_bar0, z_bar1)
        # platform plate pilots for the platform spacer screws (plate-local coords)
        sy = p.SPACER_W / 2 - 6.0
        sp_xy = []
        for f in (0.25, 0.75):
            gx = free_end_x + d_in2 * Ls * f
            for yy in (-sy, sy): sp_xy.append((gx - xc, yy))
        plate = T(platform_plate(sp_xy), translation_matrix((xc, 0, z_plate0)))
        lips = []
        ix, iy = p.TOTE_BASE_L / 2 + p.TOTE_CLEAR, p.TOTE_BASE_W / 2 + p.TOTE_CLEAR
        for sx in (-1, 1):
            for syy in (-1, 1):
                mm = np.eye(4); mm[0, 0] = -sx; mm[1, 1] = -syy
                m = translation_matrix((xc + sx * (ix + p.LIP_WALL), syy * (iy + p.LIP_WALL), z_plate1)) @ mm
                lips.append(T(lip, m))
        tote_m = T(tote, translation_matrix((xc, 0, z_plate1)))
        # cable clip on deck, cable along x toward centre; deck hole beyond it
        clip_x = cable_end_x - d_in * 12
        cm = translation_matrix((clip_x, 0, 0)) @ rotation_matrix(math.pi / 2, (0, 0, 1)) @ translation_matrix((0, -p.CLIP_L / 2, 0))
        clip_m = T(clip, cm)
        hole_x = cable_end_x - d_in * 37
        deck_cuts.append(cyl_z(p.DECK_CABLE_HOLE, -p.DECK_T - 1, 1, hole_x, 0))
        led = trimesh.creation.cylinder(radius=p.LED_D / 2, height=6, sections=SEC)
        led.apply_transform(rotation_matrix(math.pi / 2, (1, 0, 0)))
        led.apply_translation((xc, -p.DECK_W / 2 - 3 + E, -p.DECK_T / 2))
        comps["slots"][name] = dict(base_spacer=bsp, platform_spacer=psp, bar=bar, plate=plate,
                                    lips=lips, tote=tote_m, clip=clip_m, led=led)
        report[name] = dict(xc=xc, cable_end_x=cable_end_x, free_end_x=free_end_x, deck_hole_x=hole_x)
    deck = D(deck, deck_cuts)
    # electronics box + 2 straps under deck, centred
    Wi, Hi, t = strap_profile_dims()
    strap = ebox_strap_print()
    straps = []
    for yy in (-(p.EBOX_L / 2 - 40), p.EBOX_L / 2 - 40):
        m = translation_matrix((0, yy + p.STRAP_W / 2, -p.DECK_T - (2 * t + Hi))) @ rotation_matrix(math.pi / 2, (1, 0, 0))
        straps.append(T(strap, m))
    ebox = box(-p.EBOX_W / 2, p.EBOX_W / 2, -p.EBOX_L / 2, p.EBOX_L / 2,
               -p.DECK_T - (2 * t + Hi) + t, -p.DECK_T - (2 * t + Hi) + t + p.EBOX_H)
    comps["deck"] = [deck, ebox] + straps
    geo = dict(z_bar0=z_bar0, z_bar1=z_bar1, z_plate0=z_plate0, z_plate1=z_plate1)
    return comps, geo, report

def interference_checks(comps, geo):
    out = []
    def vol(a, b):
        try:
            r = I(a, b); return float(abs(r.volume)) if len(r.faces) else 0.0
        except Exception:
            return 0.0
    s1, s2 = comps["slots"]["S1"], comps["slots"]["S2"]
    deck = comps["deck"][0]
    for n, s in (("S1", s1), ("S2", s2)):
        moving = U(s["plate"], s["platform_spacer"], *s["lips"])
        out.append((f"{n} platform/plate/lips vs base spacer", vol(moving, s["base_spacer"])))
        out.append((f"{n} platform/plate/lips vs deck", vol(moving, deck)))
        out.append((f"{n} plate vs cable clip", vol(moving, s["clip"])))
        out.append((f"{n} tote vs corner lips", vol(s["tote"], U(*s["lips"]))))
        # free part of bar (outside base spacer) vs deck: inflate deck up by 0 -> geometric gap below
    m1 = U(s1["plate"], *s1["lips"], s1["tote"]); m2 = U(s2["plate"], *s2["lips"], s2["tote"])
    out.append(("S1 platform+tote vs S2 platform+tote", vol(m1, m2)))
    gaps = dict(
        bar_free_end_to_deck=geo["z_bar0"],
        bar_top_to_plate_underside=geo["z_plate0"] - geo["z_bar1"],
        base_spacer_top_to_plate_underside=geo["z_plate0"] - p.SPACER_BODY_H,
        slot_to_slot_gap=p.SLOT_GAP,
        clip_top_to_plate_underside=geo["z_plate0"] - (p.CABLE_OD - p.CLIP_SQUEEZE + p.CLIP_WALL),
    )
    return out, gaps

# ---------------------------------------------------------------- render
_PENDING = {}

def draw(ax, mesh, color, alpha=1.0, max_edge=None):
    """Queue a mesh; call flush(ax) once so all faces are depth-sorted together."""
    from matplotlib.colors import to_rgb
    m = mesh
    if max_edge is None:
        max_edge = max(float(max(m.extents)) / 25.0, 2.0)
    v, f = trimesh.remesh.subdivide_to_size(m.vertices, m.faces, max_edge=max_edge, max_iter=12)
    tris = v[f]
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
    light = np.array([0.35, -0.55, 0.75]); light /= np.linalg.norm(light)
    shade = 0.40 + 0.60 * np.clip(n @ light, 0, 1)
    cols = np.clip(np.array(to_rgb(color))[None, :] * shade[:, None], 0, 1)
    _PENDING.setdefault(id(ax), []).append((tris, np.c_[cols, np.full(len(cols), alpha)]))

def flush(ax):
    from mpl_toolkits.mplot3d.art3d import Poly3DCollection
    items = _PENDING.pop(id(ax), [])
    tris = np.concatenate([t for t, _ in items]); cols = np.concatenate([c for _, c in items])
    ax.add_collection3d(Poly3DCollection(tris, facecolors=cols, edgecolors="none"))

def frame(ax, meshes, elev=25, azim=-60):
    b = np.vstack([m.bounds for m in meshes]); lo, hi = b.min(0), b.max(0)
    ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[1], hi[1]); ax.set_zlim(lo[2], hi[2])
    ax.set_box_aspect(hi - lo); ax.view_init(elev=elev, azim=azim); flush(ax)
    ax.set_xlabel("x mm"); ax.set_ylabel("y mm"); ax.set_zlabel("z mm")

# ------------------------------------------------------------------ main
def main():
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    os.makedirs(STL_DIR, exist_ok=True); os.makedirs(PREV_DIR, exist_ok=True)
    for f in glob.glob(os.path.join(STL_DIR, "*.stl")): os.remove(f)
    cell = p.LOADCELLS[p.LOADCELL_MODEL]

    # taper check: tote must clear the lips over the full lip height
    def half(base, rim, h): return base / 2 + (rim - base) / 2 * h / p.TOTE_H
    worst = min(p.TOTE_BASE_L / 2 + p.TOTE_CLEAR - half(p.TOTE_BASE_L, p.TOTE_RIM_L, p.LIP_H - p.LIP_CHAMFER),
                p.TOTE_BASE_W / 2 + p.TOTE_CLEAR - half(p.TOTE_BASE_W, p.TOTE_RIM_W, p.LIP_H - p.LIP_CHAMFER))
    assert worst >= 0, f"tote taper hits corner lips (by {-worst:.2f} mm): lower LIP_H or raise TOTE_CLEAR"
    assert p.TOTE_MASS_LOADED_G / 1000 <= cell["capacity_kg"] * 0.8, "loaded tote > 80% of load-cell capacity"

    def tag(v): return f"{v:g}"
    parts = {}  # filename -> (mesh, printable, desc)
    for model, c in p.LOADCELLS.items():
        sfx = "" if model == p.LOADCELL_MODEL else f"_{model}"
        parts[f"loadcell_base_spacer{sfx}.stl"] = (loadcell_spacer(c, c["fixed_end_thread"]), True,
            f"{model} base spacer, cable end, {c['fixed_end_thread']} bolts")
        parts[f"loadcell_platform_spacer{sfx}.stl"] = (loadcell_spacer(c, c["free_end_thread"]), True,
            f"{model} platform spacer, free end, {c['free_end_thread']} bolts")
    parts["tote_corner_lip.stl"] = (tote_corner_lip(), True, "anti-slide corner lip, 4 per platform")
    parts[f"cable_strain_relief_clip_PLACEHOLDER_cable{tag(p.CABLE_OD)}mm.stl"] = (
        floor(T(cable_clip_installed(), rotation_matrix(math.pi, (1, 0, 0)))), True, "cable clip (print-ready, flat top down)")
    parts[f"electronics_box_mount_PLACEHOLDER_box{tag(p.EBOX_L)}x{tag(p.EBOX_W)}x{tag(p.EBOX_H)}mm.stl"] = (
        ebox_strap_print(), True, "hanger strap for project box, 2 per box (print-ready, on its side)")

    comps, geo, rep = build_assembly(cell)
    plate_S1 = comps["slots"]["S1"]["plate"].copy()
    plate_S1.apply_translation(-plate_S1.bounds.mean(0) * np.array([1, 1, 0]) - np.array([0, 0, plate_S1.bounds[0][2]]))
    parts[f"platform_plate_S1_PLACEHOLDER_{tag(p.PLATE_L)}x{tag(p.PLATE_W)}x{tag(p.PLATE_T)}mm.stl"] = (
        plate_S1, False, "CUT FROM 12 mm PLYWOOD, NOT PRINTED (holes = pilot marks)")

    all_meshes = list(comps["deck"])
    for s in comps["slots"].values():
        all_meshes += [s["base_spacer"], s["platform_spacer"], s["bar"], s["plate"], s["tote"], s["clip"], s["led"]] + s["lips"]
    assembly = U(*all_meshes)
    parts["cradle_assembly_PLACEHOLDER.stl"] = (assembly, False, "viewing only: cradle on simplified cart deck")

    # ---- concept rig (Nov 18): recreation of Rahul's concept image, see concept.py
    import concept
    c_parts, c_bodies, c_info = concept.build_concept(comps, rep)
    for fn, (m, desc) in c_parts.items():
        parts[fn] = (m, False, desc)
    c_checks = concept.checks(c_bodies, c_info)

    results = []
    bed = np.array(p.BED)
    for fn, (m, printable, desc) in parts.items():
        m.export(os.path.join(STL_DIR, fn), file_type="stl")  # binary
        chk = trimesh.load(os.path.join(STL_DIR, fn))
        ext = chk.extents
        fits = bool(np.all(np.sort(ext) <= np.sort(bed) + 1e-6)) if printable else None
        results.append(dict(file=fn, desc=desc, printable=printable, watertight=bool(chk.is_watertight),
                            winding_consistent=bool(chk.is_winding_consistent), volume_cm3=round(float(chk.volume) / 1000, 2),
                            bbox_mm=[round(float(v), 2) for v in ext], fits_bed=fits, faces=len(chk.faces),
                            degenerate_faces=int((chk.area_faces < 1e-9).sum())))
    inter, gaps = interference_checks(comps, geo)

    # ---- previews
    colors = dict(deck="#c8a97e", ebox="#d0e4f0", strap="#555555", spacer="#e07020", bar="#b0b0b8",
                  plate="#e8cfa0", lip="#2e7d32", tote="#1e50c8", clip="#222222", led="#30d050")
    fig = plt.figure(figsize=(14, 14))
    for k, (elev, azim, ttl) in enumerate(((22, -60, "isometric"), (0, -90, "front elevation (from aisle side): deck, load-cell stacks, e-box under deck"))):
        ax = fig.add_subplot(2, 1, k + 1, projection="3d")
        draw(ax, comps["deck"][0], colors["deck"], 1.0 if k == 0 else 0.5); draw(ax, comps["deck"][1], colors["ebox"], 0.6)
        for st in comps["deck"][2:]: draw(ax, st, colors["strap"])
        for s in comps["slots"].values():
            draw(ax, s["plate"], colors["plate"]); draw(ax, s["tote"], colors["tote"], 0.85 if k == 0 else 0.25)
            for l in s["lips"]: draw(ax, l, colors["lip"])
            draw(ax, s["led"], colors["led"])
            if k == 1:
                draw(ax, s["base_spacer"], colors["spacer"]); draw(ax, s["platform_spacer"], "#f0a040"); draw(ax, s["bar"], colors["bar"])
        frame(ax, all_meshes, elev, azim)
        ax.set_title(f"StockTrace cradle (PLACEHOLDER sizes) - S1 left, S2 right, {p.LOADCELL_MODEL} per slot - {ttl}")
    fig.tight_layout(); fig.savefig(os.path.join(PREV_DIR, "cradle_assembly.png"), dpi=100); plt.close(fig)

    # section-style close-up of one slot's load-cell stack (tote hidden)
    s = comps["slots"]["S1"]
    fig = plt.figure(figsize=(12, 7)); ax = fig.add_subplot(111, projection="3d")
    local = [s["base_spacer"], s["platform_spacer"], s["bar"], s["clip"]]
    draw(ax, s["base_spacer"], colors["spacer"]); draw(ax, s["platform_spacer"], "#f0a040")
    draw(ax, s["bar"], colors["bar"]); draw(ax, s["clip"], colors["clip"])
    cut_plate = I(s["plate"], box(rep["S1"]["xc"] - 120, rep["S1"]["xc"] + 120, -60, 0, -100, 200))
    draw(ax, cut_plate, colors["plate"], 0.35)
    deck_cut = I(comps["deck"][0], box(rep["S1"]["xc"] - 120, rep["S1"]["xc"] + 120, -60, 60, -100, 200))
    draw(ax, deck_cut, colors["deck"], 0.6)
    frame(ax, local + [deck_cut, cut_plate], 15, -70)
    ax.set_title(f"S1 load-cell stack: deck > base spacer > {p.LOADCELL_MODEL} bar > platform spacer > plate (half plate shown)\n"
                 f"flex gaps: bar-deck {gaps['bar_free_end_to_deck']:.1f} mm, bar-plate {gaps['bar_top_to_plate_underside']:.1f} mm")
    fig.tight_layout(); fig.savefig(os.path.join(PREV_DIR, "loadcell_stack_S1.png"), dpi=110); plt.close(fig)

    concept.render(c_bodies, os.path.join(PREV_DIR, "concept_rig_iso.png"), plt,
                   os.path.join(HERE, "reference", "concept_image_nov18.png"),
                   os.path.join(PREV_DIR, "concept_vs_render.png"))
    concept.render(c_bodies, os.path.join(PREV_DIR, "concept_rig_low_front.png"), plt, elev=4, azim=-115,
                   sub="low front-left view: black enclosure centred under the deck (USB exit on its left wall), lower stretcher, no wheels")

    sheet = {k: v for k, v in parts.items() if not k.startswith("concept_")}
    n = len(sheet); cols = 3; rows = math.ceil(n / cols)
    fig = plt.figure(figsize=(6 * cols, 5 * rows))
    pal = ["#e07020", "#f0a040", "#e07020", "#f0a040", "#2e7d32", "#222222", "#555555", "#e8cfa0", "#1e50c8"]
    for i, (fn, (m, printable, desc)) in enumerate(sheet.items()):
        ax = fig.add_subplot(rows, cols, i + 1, projection="3d")
        draw(ax, m, pal[i % len(pal)]); frame(ax, [m], *((75, -90) if "electronics_box" in fn else (30, -55)))
        r = results[i]
        ax.set_title(f"{fn}\n{r['bbox_mm'][0]:.1f} x {r['bbox_mm'][1]:.1f} x {r['bbox_mm'][2]:.1f} mm, "
                     f"{'watertight' if r['watertight'] else 'NOT WATERTIGHT'}", fontsize=8)
    fig.tight_layout(); fig.savefig(os.path.join(PREV_DIR, "parts_sheet.png"), dpi=90); plt.close(fig)

    manifest = dict(loadcell_model=p.LOADCELL_MODEL, parts=results, geometry=geo, gaps_mm=gaps,
                    interference_mm3={k: round(v, 3) for k, v in inter}, slots=rep,
                    estimates=[k for k, v in p.PARAMS.items() if v["status"] == "ESTIMATE"],
                    concept_rig=dict(source="Rahul's concept IMAGE (render, not a photo), cad/reference/concept_image_nov18.png",
                                     units="mm, Z up, floor z=0", **c_info, interference_mm3=c_checks))
    with open(os.path.join(STL_DIR, "manifest.json"), "w") as f: json.dump(manifest, f, indent=2)

    print(f"{'file':62s} {'bbox mm':>26s}  watertight  bed")
    for r in results:
        bb = " x ".join(f"{v:.1f}" for v in r["bbox_mm"])
        print(f"{r['file']:62s} {bb:>26s}  {str(r['watertight']):10s}  {r['fits_bed']}")
    print("gaps:", json.dumps(gaps)); print("interference (mm^3):", dict(inter))
    bad = [r["file"] for r in results if not r["watertight"] or r["fits_bed"] is False]
    bad += [r["file"] + " (degenerate faces)" for r in results if r["printable"] and r["degenerate_faces"]]
    bad += [k for k, v in inter if v > 1e-3]
    bad += [f"concept: {k}" for k, v in c_checks.items() if v > 1e-3]
    if not (1000 <= c_info["bench_length_mm"] <= 1200): bad.append(f"concept bench length {c_info['bench_length_mm']} mm")
    print("concept:", json.dumps({k: v for k, v in c_info.items() if k != "plaques"}), "interference:", c_checks)
    if bad: print("FAIL:", bad); sys.exit(1)
    print("OK")

if __name__ == "__main__":
    main()
