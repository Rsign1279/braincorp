"""Export the Mini cart and hardware catalog from CAD in assembled coordinates.

The printable meshes use the same parametric solids as the checked STLs. Board
details, screw heads, cable paths, and detached props are illustration meshes.
Millimeters in the CAD become meters in glTF, with +Y up and +Z at the cart front.
"""
from pathlib import Path
import json
import math

import numpy as np
import trimesh

import mini

ROOT = Path(__file__).resolve().parent.parent
GLB = ROOT / "cad/web/store_hardware.glb"
CATALOG = ROOT / "web/hardware/parts.js"
TRANSFORM = np.array([[.001, 0, 0, 0], [0, 0, .001, 0], [0, -.001, 0, 0], [0, 0, 0, 1]])
CAD = "cad/mini/README.md"
FIT = "cad/electronics_fit.json"
WIRING = "firmware/WIRING.md"
P = mini.p

GROUPS = [
    {"id": "chassis", "label": "Chassis & wheels", "color": "#8b8e86",
     "description": "Tub, service lid, push handle and passive wheel hardware."},
    {"id": "weigh", "label": "Totes & scales", "color": "#c9c6bb",
     "description": "Two independent cantilevers, with a fixed end and a free end in each slot."},
    {"id": "compute", "label": "Compute & power", "color": "#a5a89f",
     "description": "Pi 5, cooling, ESP32, two HX711 amplifiers and their mounts."},
    {"id": "wiring", "label": "Harness & indicators", "color": "#6f726a",
     "description": "Load-cell routes, LED circuits, USB serial and external cables."},
    {"id": "bench", "label": "Bench & label props", "color": "#dedbcf",
     "description": "Detached tools and accessories used to prepare or demonstrate the rig."},
    {"id": "roadmap", "label": "Autonomy additions", "color": "#e9e6dc",
     "description": "Proposed parts staged beside the cart for camera, inference and actuation."},
]

DARK = "#39474c"
GRAPHITE = "#243139"
STEEL = "#9daeb7"
SILVER = "#d1dadd"
GOLD = "#d5aa61"
MINT = "#72cba9"
BLUE = "#6896a9"
PAPER = "#e1e5d8"
RD = "#c95749"
INK = "#283e45"
PINS = "#cb9b4e"
MATTE_STEEL = 0.52


def piece(mesh, color, metallic=0.0):
    return mesh, color, metallic


def block(cx, cy, cz, dx, dy, dz):
    return mini.box(cx-dx/2, cx+dx/2, cy-dy/2, cy+dy/2, cz-dz/2, cz+dz/2)


def tube(points, radius, sections=10):
    return trimesh.util.concatenate([
        trimesh.creation.cylinder(radius=radius, sections=sections, segment=(a, b))
        for a, b in zip(points, points[1:])
    ])


def axis_points(axis, at, a, b):
    start, end = list(at), list(at)
    start[axis] += a
    end[axis] += b
    return start, end


def screw(diameter, length, at, axis=2, inward=-1, head=None):
    head_d, head_h = head or P.CAP_HEAD[f"M{diameter}"]
    shank = tube(axis_points(axis, at, 0, inward * length), diameter / 2, 14)
    head_shell = tube(axis_points(axis, at, 0, -inward * head_h), head_d / 2, 18)
    socket = tube(axis_points(axis, at, -inward * (head_h*.55), -inward * (head_h+.1)), diameter * .29, 6)
    return trimesh.util.concatenate([shank, mini.D(head_shell, [socket])])


def insert(at, axis=2, inward=-1):
    a, b = axis_points(axis, at, 0, inward * P.INSERT_M3_L)
    return trimesh.creation.annulus(r_min=1.48, r_max=P.INSERT_M3_OD / 2, sections=16, segment=(a, b))


def socket(bounds, front):
    """Visual connector shell with open face. The AABB establishes the real datum."""
    x0, x1, y0, y1, z0, z1 = bounds
    wall = .55 if front else .75
    cavity = (x0+wall, x1-wall, y0-.2, y1-.9, z0+wall, z1-wall) if front else (
        x0+1.1, x1+.2, y0+wall, y1-wall, z0+wall, z1-wall)
    return mini.D(mini.boxa(bounds), [mini.boxa(cavity)])


class Assembly:
    def __init__(self):
        self.scene = trimesh.Scene()
        self.parts = []
        self.materials = {}

    def add(self, id_, name, group, status, quantity, detail, alignment, source,
            solids, explode, stage="cart"):
        names, bounds = [], []
        for i, (mesh, color, metal) in enumerate(solids):
            node = f"{id_.replace('-', '_')}_{i}"
            mesh = mesh.copy()
            mesh.apply_transform(TRANSFORM)
            key = color, metal
            if key not in self.materials:
                rgba = [int(color[i:i+2], 16) for i in (1, 3, 5)] + [255]
                self.materials[key] = trimesh.visual.material.PBRMaterial(
                    name=f"Finish {color}", baseColorFactor=rgba, metallicFactor=metal,
                    roughnessFactor=.38 if metal else .71)
            mesh.visual = trimesh.visual.TextureVisuals(material=self.materials[key])
            self.scene.add_geometry(mesh, geom_name=node, node_name=node)
            names.append(node)
            bounds.append(mesh.bounds)
        extent = np.concatenate(bounds)
        anchor = ((extent.min(axis=0) + extent.max(axis=0)) / 2).round(5).tolist()
        self.parts.append(dict(id=id_, name=name, group=group, status=status, quantity=quantity,
                               detail=detail, alignment=alignment, source=source, meshNames=names,
                               explode=explode, anchor=anchor, stage=stage))

    def write(self):
        CATALOG.parent.mkdir(parents=True, exist_ok=True)
        GLB.write_bytes(self.scene.export(file_type="glb", include_normals=False))
        text = '// Generated by cad/export_store_hardware.py. The mesh IDs match the GLB.\n'
        text += 'export const HARDWARE_ASSET = "/cad/web/store_hardware.glb";\n'
        text += "export const HARDWARE_GROUPS = " + json.dumps(GROUPS, indent=2, ensure_ascii=False) + ";\n"
        text += "export const HARDWARE_PARTS = " + json.dumps(self.parts, indent=2, ensure_ascii=False) + ";\n"
        CATALOG.write_text(text, encoding="utf-8")
        print(f"Exported {len(self.parts)} catalog parts, {len(self.scene.geometry)} named meshes, {GLB.stat().st_size:,} bytes")


def printed(assembly, solids):
    add = assembly.add
    stl = "cad/stl/mini/"
    add("tub", "Chassis tub", "chassis", "printable", 1,
        "203.2 mm long. Contains the four Pi and eight amplifier standoffs, ESP32 pedestal, tie anchors, and port vents.",
        "This is the assembly datum. Press the twelve inserts into the six lid bosses, four axle bosses and two handle seats.",
        stl+"mini_tub.stl", [piece(solids["tub"], DARK)], [0, 0, 0])
    add("deck", "Ventilated deck and lid", "chassis", "printable", 1,
        "4 mm lid with two fixed-end load-cell cradles, eight overload posts, S1/S2 engraving, two LED bezels, and the Pi grille.",
        "Seats on the tub with six M3 screws. The front LEDs and service ports share the front datum. The platform posts are designed to engage after 1 mm of travel.",
        stl+"mini_deck.stl", [piece(solids["deck"], PAPER)], [0, .102, 0])
    add("handle", "Left push handle", "chassis", "printable", 1,
        "6 mm printable plate that keeps the documented cart hand-pushed.",
        "Sits flush on the left end. Two M3 × 10 screws align with the end-wall inserts.",
        stl+"mini_handle.stl", [piece(solids["handle"], DARK)], [-.042, .006, 0])
    for side, sx in (("L", -1), ("R", 1)):
        for edge, sy in (("F", -1), ("B", 1)):
            entry = side + edge
            label = ("Left " if sx < 0 else "Right ") + ("front" if sy < 0 else "rear")
            wheel = solids["wheel_"+entry].copy()
            wheel.apply_transform(mini.rotation_matrix(math.pi, (1, 0, 0), point=wheel.bounds.mean(axis=0)))
            add("wheel-"+entry.lower(), label+" passive wheel", "chassis", "printable", 1,
                "30 mm wheel with a hub shoulder around a nominal M3 axle.",
                "Inboard hub contacts the axle boss. The screw shank is the running surface and the rim turns freely.",
                stl+"mini_wheel.stl", [piece(wheel, GRAPHITE)], [sx*.004, .002, -sy*.036])

    for slot, sgn in mini.SLOTS:
        tote = "T01" if sgn < 0 else "T02"
        add("platform-"+slot.lower(), slot+" weigh platform", "weigh", "printable", 1,
            "91.6 × 83.6 mm plate with locating corner lips and a counterbore for the free-end screw.",
            f"Seat {tote} inside the lips. {slot} mirrors the opposite slot by a 180° rotation. The platform only touches the free end of its bar through the spacer.",
            stl+"mini_platform.stl", [piece(solids["platform_"+slot], SILVER)], [0, .184, 0])
        add("spacer-"+slot.lower(), slot+" free-end spacer", "weigh", "printable", 1,
            "4 mm layer between the bar and plate, specified at 100% infill.",
            "Printed channel faces up on the printer bed and down onto the bar during assembly. Its open channel aligns with the free-end hole.",
            stl+"mini_platform_spacer.stl", [piece(solids["spacer_"+slot], GOLD)], [0, .155, 0])
        add("tote-"+tote.lower(), tote+" printed tote", "weigh", "printable", 1,
            "60 mm tapered tote with raised ID, hand holes and six recessed ballast wells.",
            f"Flat bottom locates inside {slot}'s four corner lips. The raised ID and separate printed QR face the scanner.",
            stl+"mini_tote_"+tote+".stl", [piece(solids["tote_"+tote], MINT if sgn < 0 else BLUE)], [0, .237, 0])
        add("cover-"+tote.lower(), tote+" ballast cover", "weigh", "printable", 1,
            "1.6 mm removable plate over the ballast pockets.",
            "Drop it onto the tote's internal floor above the six wells. Tape or glue after weighing and confirming fit.",
            stl+"mini_tote_ballast_cover.stl", [piece(solids["cover_"+tote], BLUE)], [0, .319, 0])
        pitch = mini.WELL_D + 2.4
        z = mini.PLATE_Z1 + mini.TOTE_FLOOR - mini.WELL_DEPTH
        coins = [
            piece(mini.cyl(P.COIN[0], z+i*P.COIN[1], z+(i+1)*P.COIN[1]-.10,
                           "z", (sgn*mini.XC+x*pitch, mini.YC+y*pitch, 0), sections=18), SILVER, .45)
            for x in (-1, 0, 1) for y in (-.5, .5) for i in range(5)
        ]
        add("ballast-"+tote.lower(), tote+" coin ballast", "weigh", "documented", 30,
            "Five 5 g nickels per well give 150 g nominal ballast. Equivalent nuts or washers can be weighed in.",
            "Each of the six stacks rests inside a well under the cover. Measure the finished tote and use its real mass for calibration.",
            CAD, coins, [0, .305, 0])


def fasteners(assembly):
    add = assembly.add
    deck_centers = mini.boss_positions()
    add("lid-inserts", "Lid heat-set inserts · M3 × 5.7", "chassis", "documented", 6,
        "Six of the twelve brass inserts, nominal Ø4.6 mm outside and 5.7 mm deep.",
        "Seat flush in the upward-opening tub bosses. The hole compensation is a print assumption.",
        CAD, [piece(insert((x, y, mini.ZT)), GOLD, .5) for x, y in deck_centers], [0, .022, 0])
    add("lid-screws", "Lid screws · M3 × 8 nominal", "chassis", "documented", 6,
        "One screw per lid boss. The length depends on the printed stack and insert seating.",
        "Drive from the top through the deck clearance holes into the tub inserts. Confirm about 4 mm insert engagement.",
        CAD, [piece(screw(3, 8, (x, y, mini.ZD)), STEEL, MATTE_STEEL) for x, y in deck_centers], [0, .130, 0])
    axles, axle_inserts = [], []
    for sx in (-1, 1):
        for sy in (-1, 1):
            face = sy * (mini.W/2+P.AXLE_BOSS[1])
            outer = face + sy * (P.WHEEL_W + P.WHEEL_HUB[1])
            axles.append(piece(screw(3, 16, (sx*mini.WHEEL_X, outer, mini.AXLE_Z), 1, -sy), STEEL, MATTE_STEEL))
            axle_inserts.append(piece(insert((sx*mini.WHEEL_X, face, mini.AXLE_Z), 1, -sy), GOLD, .5))
    add("axle-inserts", "Wheel heat-set inserts · M3 × 5.7", "chassis", "documented", 4,
        "Four brass inserts at the axle-bearing bosses.", "Press from the outside along each wheel axis.",
        CAD, axle_inserts, [0, .014, 0])
    add("axles", "Wheel axles · M3 × 16", "chassis", "documented", 4,
        "Four screws serve as axle pins. A shoulder screw gives a smoother running surface.",
        "Insert from the outside. The nominal screw protrudes 7.0 mm beyond the wheel into a 6.7 mm modeled blind hole. Confirm free spin and seating with the actual hardware.",
        CAD, axles, [0, .031, 0])
    handle_centers = [(-mini.L/2, side*P.HANDLE_SCREW_Y, mini.HANDLE_SCREW_Z) for side in (-1, 1)]
    add("handle-inserts", "Handle heat-set inserts · M3 × 5.7", "chassis", "documented", 2,
        "The final pair of brass inserts anchors the handle.", "Press inward from the left end of the tub.",
        CAD, [piece(insert(at, 0, 1), GOLD, .5) for at in handle_centers], [-.014, .005, 0])
    add("handle-screws", "Handle screws · M3 × 10 nominal", "chassis", "documented", 2,
        "Two nominal 10 mm fasteners for the 6 mm handle.", "Drive from left to right into the handle inserts.",
        CAD, [piece(screw(3, 10, (x-P.HANDLE_T, y, z), 0, 1), STEEL, MATTE_STEEL)
              for x, y, z in handle_centers], [-.065, .008, 0])

    fixed, free = [], []
    cell = mini.cell
    for slot, sgn in mini.SLOTS:
        _, xcab, xfree = mini.bar_x(sgn)
        for h in cell["holes"]:
            fixed.append(piece(screw(5, 16, (xcab+sgn*h, mini.YC, mini.ZT), 2, 1), STEEL, MATTE_STEEL))
            free.append(piece(screw(5, 12, (xfree-sgn*h, mini.YC, mini.PLATE_Z1-mini.CB_DEPTH)), STEEL, MATTE_STEEL))
    add("fixed-screws", "Fixed-end bar screws · M5 × 16", "weigh", "documented", 2,
        "Single M5 per fixed end on the illustrated 55 mm TAL220B variant.",
        "Insert upward from the underside of the deck. For the 80 mm TAL220, the matched CAD uses four M5 × 16 fixed-end screws.",
        CAD, fixed, [0, .075, 0])
    add("free-screws", "Free-end bar screws · M5 × 12", "weigh", "documented", 2,
        "Single M5 per free end on the TAL220B variant.",
        "Insert downward through the plate counterbore and spacer. The 80 mm TAL220 alternative uses four M4 × 10 screws.",
        CAD, free, [0, .213, 0])


def electronics(assembly, prox):
    add = assembly.add
    bounds, _ = prox["pi_pcb"]
    x0, x1, y0, y1, z0, z1 = bounds
    ppart, ppos, pfn = mini.placed("pi")
    pcb_holes = [mini.bay2cart(*pfn(*mini.jv(h)), mini.jv(ppos["z_pcb"])) for h in ppart["holes"]["xy"]]
    pi = mini.D(mini.boxa(bounds), [mini.cyl(P.PI_HOLE_D, z0-1, z1+1, "z", at) for at in pcb_holes])
    pi_solids = [
        piece(pi, "#347d5d"),
        piece(block(x1-59, y0+30, z1+1, 12, 12, 2), "#bfc8c0", .35),
        piece(block(x0+30, y1-4, z1+1.5, 51, 5, 3), GRAPHITE),
        piece(block(x0+30, y1-4, z1+3.4, 50, 2.2, 1.1), PINS, .5),
        piece(block(x0+9, y0+13, z1+1, 9, 5, 2), INK),
    ]
    for name, (box, category) in prox.items():
        if category == "jack" and name != "jack:esp32_micro_usb":
            pi_solids.append(piece(socket(box, "hdmi" in name or "usbc" in name), SILVER, .6))
    add("pi", "Raspberry Pi 5", "compute", "documented", 1,
        "85 × 56 mm SBC. Runs the browser and consumes USB serial from the ESP32.",
        "Board holes line up with the 58 × 49 mm standoff pattern. USB-C and dual micro-HDMI face the front. USB-A and Ethernet face the right.",
        FIT, pi_solids, [.025, .060, 0])
    add("pi-screws", "Pi mounting screws · M2.5 × 6 nominal", "compute", "documented", 4,
        "Four self-tapping screws for the Pi's nominal Ø2.7 mm holes.",
        "Go through the PCB into the printed standoffs. Confirm the screw length against the pilot and the printed floor.",
        CAD, [piece(screw(2.5, 6, (x,y,z1), head=(4.5,1.7)), STEEL, MATTE_STEEL)
              for x, y, _ in pcb_holes], [.025, .084, 0])
    cx, cy = (x0+x1)/2, (y0+y1)/2
    length, width, height = P.COOLER
    thermal = [piece(block(cx, cy, z1+1.2, length, width, 2.4), STEEL, .65)]
    thermal.extend(piece(block(cx-length*.46+i*2.3, cy, z1+6.3, 1.1, width, 8), SILVER, .62)
                   for i in range(26))
    thermal.append(piece(mini.cyl(26, z1+height-4, z1+height, "z", (cx+7, cy, 0)), GRAPHITE))
    thermal.append(piece(mini.cyl(9.2, z1+height, z1+height+.15, "z", (cx+7, cy, 0)), STEEL, .18))
    add("cooler", "Raspberry Pi Active Cooler", "compute", "documented", 1,
        "63.5 × 42.5 × 13.7 mm cooling envelope, with fan and heatsink illustrated.",
        "Sits above the Pi processor. The vents align with the Pi. The design leaves at least 5 mm above the cooler intake.",
        FIT, thermal, [.025, .105, 0])
    add("micro-sd", "microSD card", "compute", "documented", 1,
        "Boot media for Raspberry Pi OS and the browser build.",
        "Slides in under the Pi from its left edge. The CAD reserves lid-off access beside the card.",
        FIT, [piece(block(x0+1, y0+28, z0-.65, 15, 11, 1), "#344552"),
              piece(block(x0-4.4, y0+28, z0-.15, 3, 8, .15), PAPER)], [-.061, .049, 0])

    eb, _ = prox["esp32_pcb"]
    em, _ = prox["esp32_module+antenna"]
    ex0, ex1, ey0, ey1, ez0, ez1 = eb
    ej, _ = prox["jack:esp32_micro_usb"]
    esp = [piece(mini.boxa(eb), "#255c51"), piece(mini.boxa(em), STEEL, .35), piece(socket(ej, False), SILVER, .64)]
    for y in (ey0+1.52, ey1-1.52):
        esp.append(piece(block((ex0+ex1)/2, y, ez0-.85, ex1-ex0-2, 2.5, 1.7), GRAPHITE))
        for i in range(19):
            esp.append(piece(block(ex0+1.27+2.54*i, y, ez0-3.3, .6, .6, 3.2), PINS, .56))
    add("esp32", "ESP32-DevKitC V4", "compute", "documented", 1,
        "DevKitC V4 with USB-UART bridge and WROOM module. Current cradle firmware reads the two scales and drives the slot indicators.",
        "Rests on the center pedestal between the two header rows. The micro-USB connector faces the right-wall opening.",
        WIRING, esp, [-.024, .057, -.016])
    add("foam-tape", "Double-sided foam tape", "compute", "documented", "1 strip",
        "Illustrated as a thin foam layer for the DevKitC board without mounting holes.",
        "Cut to the 34 × 16 mm pedestal and place between the header rows. The installed thickness has to preserve USB opening alignment.",
        CAD, [piece(block((ex0+ex1)/2, (ey0+ey1)/2, ez0-.12, 34, 16, .24), PAPER)], [-.024, .041, -.016])

    for index, (slot, sgn) in enumerate(mini.SLOTS):
        hid = "hx711_"+slot
        hb, _ = prox[hid+"_pcb"]
        hx0, hx1, hy0, hy1, hz0, hz1 = hb
        part, pos, fn = mini.placed(hid)
        holes = [mini.bay2cart(*fn(*mini.jv(h)), pos["z_pcb"]) for h in part["holes"]["xy"]]
        pcb = mini.D(mini.boxa(hb), [mini.cyl(3.3, hz0-1, hz1+1, "z", at) for at in holes])
        hx_parts = [
            piece(pcb, "#a64342"), piece(block((hx0+hx1)/2, (hy0+hy1)/2, hz1+.6, 7, 5, 1.2), GRAPHITE),
        ]
        for x in (hx0+3, hx1-3):
            for i in range(5):
                hx_parts.append(piece(mini.cyl(1.5, hz1, hz1+.24, "z", (x, hy0+5+3.2*i, 0), sections=12), PINS, .5))
        add("hx711-"+slot.lower(), f"{slot} SparkFun HX711 · SEN-13879", "compute", "documented", 1,
            "30.48 × 22.86 mm breakout, 24-bit load-cell amplifier. The documented default is 10 samples per second.",
            f"Align all four standoff holes. Analog leads arrive from {slot}; the ESP32 uses "
            + ("DOUT GPIO32 and SCK GPIO33." if index == 0 else "DOUT GPIO25 and SCK GPIO26."),
            WIRING, hx_parts, [-.050, .048, sgn*.024])
        add("hx711-screws-"+slot.lower(), f"{slot} HX711 screws · M3 × 6 nominal", "compute", "documented", 4,
            "Four self-tapping screws and nominal Ø2.6 mm pilots per amplifier.",
            "Match the 25.40 × 17.78 mm mounting hole pattern. Confirm screw length with the actual board.",
            CAD, [piece(screw(3, 6, (x, y, hz1), head=(5.1,1.9)), STEEL, MATTE_STEEL)
                  for x, y, _ in holes], [-.050, .069, sgn*.024])

        b, _ = prox["bar_"+slot]
        bx0, bx1, by0, by1, bz0, bz1 = b
        _, xcab, xfree = mini.bar_x(sgn)
        holes = [
            mini.cyl(5, bz0-1, bz1+1, "z", (x, mini.YC, 0))
            for x in (xcab+sgn*mini.cell["holes"][0], xfree-sgn*mini.cell["holes"][0])
        ]
        gauge = [mini.cyl(4.0, by0-1, by1+1, "y", (sgn*mini.XC+i, 0, (bz0+bz1)/2), sections=18)
                 for i in (-2.6, 2.6)]
        bar = mini.D(mini.boxa(b), holes+gauge)
        add("load-cell-"+slot.lower(), f"{slot} TAL220B bar load cell", "weigh", "documented", 1,
            "5 kg rated / 55 × 12.7 × 12.7 mm envelope. The gauge cutout is illustrative.",
            f"The cable end bolts to {slot}'s deck pedestal. The opposite end floats below the spacer. Keep the gauge zone clear.",
            WIRING, [piece(bar, SILVER, .65)], [0, .129, 0])
        led_bounds, _ = prox["led_"+slot]
        add("led-"+slot.lower(), f"{slot} 5 mm LED", "wiring", "documented", 1,
            "Plain discrete slot indicator and separate series resistor. The cradle firmware drives it when the slot is selected.",
            "Push from below into the deck bezel, flange under the lid. Route the legs flat with the harness.",
            WIRING, [piece(mini.proxy_mesh("led_"+slot, led_bounds), MINT),
                     piece(tube([(sgn*mini.XC-1,mini.LED_Y,mini.ZT-1),(sgn*mini.XC-1,mini.LED_Y,mini.ZT-5)], .3), STEEL, .35),
                     piece(tube([(sgn*mini.XC+1,mini.LED_Y,mini.ZT-1),(sgn*mini.XC+1,mini.LED_Y,mini.ZT-5)], .3), STEEL, .35)],
            [0, .086, .008])


def tie(center, width, height):
    x, y, z = center
    path = [(x-width/2,y,z), (x-width/2,y,z+height), (x+width/2,y,z+height),
            (x+width/2,y,z), (x-width/2,y,z)]
    return [piece(tube(path, .45, 6), GRAPHITE),
            piece(block(x-width/2, y, z+height, 2.4, 2.8, 2), DARK)]


def wiring(assembly, prox):
    add = assembly.add
    esp, _ = prox["esp32_pcb"]
    for slot, sign in mini.SLOTS:
        lid_x, lid_y = mini.lead_hole_xy(sign)
        _, cable_x, _ = mini.bar_x(sign)
        hx, _ = prox["hx711_"+slot+"_pcb"]
        leads = []
        for i, color in enumerate(("#ec685c", "#39444d", "#6cbb82", "#edf0e7")):
            delta = (i-1.5)*.64
            start = (cable_x, mini.YC+delta, mini.BAR_Z0+4+delta)
            passage = (lid_x+delta, lid_y, mini.ZT-2)
            floor = (lid_x+delta,lid_y+8,mini.ZF+6)
            target = (hx[0]+2.5, (hx[2]+hx[3])/2+delta*3, hx[5]+1.1)
            leads.append(piece(tube([start, (lid_x+delta,lid_y+3,mini.ZD+6),
                                      (lid_x+delta,lid_y,mini.ZD+2), passage, floor,
                                      (target[0]-6,target[1],mini.ZF+6), target], .35), color))
        add("bridge-wire-"+slot.lower(), f"{slot} four-wire load-cell lead", "wiring", "documented", "1 lead",
            "Red E+, black E−, green A+, white A−. The 200 mm factory lead is illustrated locally.",
            f"Leaves the fixed end, loops around the {slot} deck bridge, drops through its Ø6 mm hole, then clips to the floor anchor and amplifier.",
            WIRING, leads, [sign*.022, .038, -.006])

        jumpers = []
        for i, color in enumerate(("#e9bb68", "#8c9ee4", "#e77e6b", "#b1e1cd", "#4b5c68")):
            dx = i*1.05
            hy = hx[2]+5+i*3.1
            start = (hx[1]-2.3, hy, hx[5]+.8)
            end = (esp[0]+3+(0 if sign < 0 else 12)+dx*2, esp[3]-1.8, esp[4]-3.4)
            jumpers.append(piece(tube([start, (hx[1]+4,hy+2+dx,mini.ZF+7), (end[0]-5,end[1]+7+dx,end[2]-4), end], .42), color))
        add("logic-wire-"+slot.lower(), f"{slot} HX711-to-ESP32 jumpers", "wiring", "documented", "5 conductors",
            "Separate data and clock lines, plus 5 V analog, 3.3 V logic, and common ground.",
            "Run from the amplifier's digital pad row to the documented ESP32 header pins, keeping cable away from the bar's flexing zone.",
            WIRING, jumpers, [sign*.013, .030, -.017])

        y = mini.LED_Y+9
        x = sign*mini.XC
        z = mini.ZF+6.5
        endx = esp[0]+(25 if sign < 0 else 30)
        group = [
            piece(tube([(x-1, mini.LED_Y, mini.ZT-5),(x-3,y,z),(x-8,y,z)], .34), "#ef855b"),
            piece(tube([(x+1, mini.LED_Y, mini.ZT-5),(x+3,y+4,z),(endx,esp[2]-4,z),
                        (endx,esp[2]+1.5,esp[4]-4)], .34), "#4b5c68"),
            piece(tube([(x-16,y,z),(x-19,y,z),(endx-4,esp[2]-6,z),
                        (endx-4,esp[2]+1.5,esp[4]-4)], .34), "#ef855b"),
        ]
        add("led-harness-"+slot.lower(), f"{slot} indicator harness", "wiring", "documented", "2 conductors",
            f"GPIO{27 if sign < 0 else 14} feeds the LED through a series resistor; the cathode goes to common ground.",
            "Bend the LED legs flat under the lid, and route both leads to the third floor anchor.",
            WIRING, group, [0,.025,.020])
        resistor = [piece(tube([(x-16,y,z),(x-8,y,z)], 1.05), "#d1bb8d")]
        resistor.extend(piece(tube([(x+d,y,z),(x+d+.36,y,z)], 1.09, 12), color)
                        for d, color in ((-14.7,"#c2754f"),(-13.5,"#c2754f"),(-12.2,"#50382a"),(-10.2,"#bea366")))
        add("resistor-"+slot.lower(), f"{slot} 330 Ω series resistor", "wiring", "documented", 1,
            "Quarter-watt axial resistor shown in series with the LED's anode lead.",
            "Sits inline in the harness; leave the LED leg keep-out beneath the deck clear.",
            WIRING, resistor, [0,.051,.027])

    zip_deck, zip_floor = [], []
    for _, sign in mini.SLOTS:
        x, y = mini.lead_hole_xy(sign)
        zip_deck.extend(tie((x,y+8,mini.ZD+1.6), 8.5, 4.3))
        zip_floor.extend(tie((x,y+8,mini.ZF+1.6), 9, 4.2))
    zip_floor.extend(tie((-55,-40,mini.ZF+1.6), 9, 4.2))
    add("zip-ties-deck", "Deck strain-relief ties", "wiring", "documented", 2,
        "Small cable ties, no wider than 2.5 mm.", "One feeds through the deck bridge beside each load-cell pass-through.",
        CAD, zip_deck, [0,.133,0])
    add("zip-ties-floor", "Floor strain-relief ties", "wiring", "documented", 3,
        "Three small cable ties, no wider than 2.5 mm.", "Two floor anchors capture the load-cell leads and the third captures the LED harness.",
        CAD, zip_floor, [0,.019,0])

    pi_usb, _ = prox["jack:usb_stack_a"]
    esp_usb, _ = prox["jack:esp32_micro_usb"]
    def right(box):
        return box[1], (box[2]+box[3])/2, (box[4]+box[5])/2
    px, py, pz = right(pi_usb)
    ex, ey, ez = right(esp_usb)
    serial_path = [(ex+10,ey,ez), (ex+21,ey,ez), (ex+29,ey-6,ez-2),
                   (px+29,py+8,pz+2), (px+21,py,pz), (px+10,py,pz)]
    add("usb-serial", "Micro-USB to USB-A data cable", "wiring", "documented", 1,
        "Carries 115200 baud USB serial and supplies the ESP32 from the host. Use a data-capable cable.",
        "Both plugs face the right wall. Bring the cable out of the ESP32 opening and loop back to a Pi USB-A port.",
        WIRING, [piece(block(ex+6,ey,ez,12,10.6,5), DARK), piece(block(px+6,py,pz,12,15,6.5), DARK),
                 piece(tube(serial_path, 1.7), "#4d6a77")], [.035,.021,0])

    usb_c, _ = prox["jack:usbc_power"]
    ux, uy, uz = (usb_c[0]+usb_c[1])/2, usb_c[2], (usb_c[4]+usb_c[5])/2
    path = [(ux,uy-12,uz),(ux,uy-25,uz),(ux+8,uy-37,8),(ux+27,uy-46,6),(ux+53,uy-45,11)]
    add("power-supply", "Pi 5 USB-C power supply and lead", "wiring", "documented", 1,
        "External power. The reference supply is rated 27 W, with a 5.1 V / 5 A Pi power profile.",
        "USB-C plug passes through the merged front-wall opening. The mains adapter stays off the cart.",
        CAD, [piece(block(ux,uy-6,uz,12.35,12,6.5), DARK),
              piece(tube(path, 1.6), DARK), piece(block(ux+68,uy-45,14,33,31,27), PAPER)], [.014,.009,.016])
    hdmi, _ = prox["jack:micro_hdmi_0"]
    hx, hy, hz = (hdmi[0]+hdmi[1])/2, hdmi[2], (hdmi[4]+hdmi[5])/2
    add("hdmi-lead", "Micro-HDMI display lead", "bench", "bench", 1,
        "Micro-HDMI to HDMI for an optional local display.",
        "Uses the shared front-wall service opening and an HDMI input on the monitor. The cable route shown is illustrative.",
        CAD, [piece(block(hx,hy-6,hz,11.5,12,7), GRAPHITE),
              piece(tube([(hx,hy-10,hz),(hx,hy-29,6),(hx-5,hy-39,5),(hx-19,hy-46,4.5)], 1.2), DARK),
              piece(block(hx-23,hy-46,4.5,13,10,5), GRAPHITE)], [.013,.01,.016], "bench")


def label_stand(assembly):
    add = assembly.add
    angle = math.radians(P.QR_TILT)
    for card, x, y in ((41, -145, 55), (62, -154, -14)):
        name = f"mini_bay_qr_stand_{card}mm.stl"
        mesh = mini.mv(mini.qr_stand(card), x,y,0)
        add("qr-stand-"+str(card), f"{card} mm bay QR stand", "bench", "printable", 1,
            f"Separate printable stand with a {card} mm pocket at a 70° reading angle.",
            "Place by the shelf bay on the fixture, with its card face toward the scanner.",
            "cad/stl/mini/"+name, [piece(mesh, "#688d88")], [0,0,0], "bench")
        sheet = mini.box(-card*.49,card*.49,-.53,-.10,0,card*.98)
        sheet.apply_transform(mini.rotation_matrix(-(math.pi/2-angle),(1,0,0)))
        offset = 7.0
        sheet.apply_translation((x,y+offset*math.cos(angle),offset*math.sin(angle)))
        add("qr-card-"+str(card), f"{card} mm bay QR card", "bench", "bench", 1,
            "One ST:BAY identifier from the reference label sheet. The mesh depicts the carrier card.",
            "Trim the printed code to the pocket and apply removable tape. Face the code into the aisle.",
            "labels/stocktrace_labels.pdf", [piece(sheet,PAPER)], [0,.012,.012], "bench")


def peripherals(assembly):
    add = assembly.add
    add("scanner", "USB keyboard-wedge barcode scanner", "bench", "bench", 1,
        "USB QR-capable scanner for the physical Pi demo. Sends characters and then Enter.",
        "Connect to Pi USB-A and scan a bay, tote, or SKU label when the app is listening.",
        "PROPS_CHECKLIST.md", [piece(block(140,48,18,26,20,16), GRAPHITE),
              piece(block(140,37,26,27,13,12), DARK), piece(block(140,29.8,27,22,.5,6.4), BLUE)], [0,0,0], "bench")
    add("display", "Monitor and stand", "bench", "bench", "Optional",
        "External display for Raspberry Pi OS and Chromium. Proxy is scaled for the bench scene.",
        "Connect to a micro-HDMI output through the display lead. Place alongside the cart where the audience can see.",
        "PROPS_CHECKLIST.md", [piece(block(205,91,55,97,7,59), GRAPHITE),
              piece(block(205,87.1,55,89,.9,51), "#55747f"), piece(block(205,92,16,10,12,22), STEEL,.4),
              piece(block(205,92,2,33,21,4), GRAPHITE)], [0,0,0], "bench")
    add("keyboard", "Keyboard and mouse", "bench", "bench", "Optional",
        "External controls for the Pi browser. The physical scanner acts as a second keyboard.",
        "Plug into the available Pi USB ports or use compatible Bluetooth peripherals.",
        "PROPS_CHECKLIST.md", [piece(block(188,59,2.5,58,17,5), GRAPHITE),
              piece(block(188,59,5.15,53,13,1), STEEL),
              piece(block(229,59,3,10,16,6), GRAPHITE)], [0,0,0], "bench")
    add("reference-mass", "Calibration reference mass", "bench", "bench", 1,
        "A measured reference around 500 g for TAL220B. The bottle proxy depicts an example.",
        "Tare the empty slots. Place the real weighed object on S1 then S2 and calibrate with the measured gram value.",
        WIRING, [piece(mini.cyl(18,0,31,"z",(153,-29,0)), "#7aacc0"),
              piece(mini.cyl(10,30.9,36,"z",(153,-29,0)), PAPER),
              piece(mini.cyl(10,36,39,"z",(153,-29,0)), MINT)], [0,0,0], "bench")
    add("kitchen-scale", "Reference kitchen scale", "bench", "bench", "Alternative",
        "Optional kitchen scale to measure the exact reference mass and prepared totes.",
        "Operate off-cart on a flat surface. Record the gram value used by the cradle calibration command.",
        WIRING, [piece(block(191,-36,2.2,44,36,4.4), DARK),
              piece(mini.cyl(31,4.3,6.5,"z",(191,-34,0)), SILVER,.5),
              piece(block(191,-52.5,4.4,11,3,.7), MINT)], [0,0,0], "bench")
    add("soldering-iron", "Soldering iron and insert tip", "bench", "bench", "Assembly tool",
        "Bench tool for fitting the M3 brass heat-set inserts.",
        "Apply it to the insert axes before installing electronics, then remove it from the work area.",
        CAD, [piece(tube([(143,-83,6),(176,-83,6)],4.5), "#628c8f"),
              piece(tube([(176,-83,6),(193,-83,6)],2.2), SILVER,.5),
              piece(tube([(193,-83,6),(199,-83,6)],1.0), STEEL,.45)], [0,0,0], "bench")
    add("pla", "PLA filament", "bench", "bench", "≈527 g",
        "Estimated printed material for all listed quantities. The reference plan takes about 14.8 hours across three 220 mm plates.",
        "Slice the individual STLs in their documented orientations. Keep the free-end spacers at 100% infill.",
        "cad/stl/mini/manifest.json",
        [piece(trimesh.creation.annulus(r_min=5,r_max=20,segment=((217,-66,0),(217,-66,3))), DARK),
         piece(trimesh.creation.annulus(r_min=5,r_max=20,segment=((217,-66,13),(217,-66,16))), DARK),
         piece(trimesh.creation.annulus(r_min=5,r_max=18,segment=((217,-66,3),(217,-66,13))), MINT)],
        [0,0,0], "bench")

    alternative = [
        piece(mini.D(block(x,-82,6.35,80,12.7,12.7), [
              mini.cyl(d,-1,14,"z",(x+offset,-82,0)) for d,offset in ((5,-35),(5,-20),(4,20),(4,35))
        ]), SILVER,.60) for x in (-44,44)
    ]
    add("tal220-alternative", "Alternate 80 mm TAL220 load cells", "bench", "bench", "2 if selected",
        "Alternate 10 kg variant, illustrated separately from the assembled 5 kg TAL220B carts.",
        "Use the matched tub, deck, platform and spacer STLs from the TAL220 subdirectory. Fit M5 fixed-end and M4 free-end screws.",
        "cad/stl/mini/TAL220/manifest.json", alternative, [0,0,0], "bench")
    for label, diameter, length, x, end in [
        ("M5 × 16", 5, 16, -62, "fixed"),
        ("M4 × 10", 4, 10, 39, "free"),
    ]:
        add("tal220-fasteners-"+end, "Alternate TAL220 "+end+"-end screws · "+label, "bench", "bench", "4 if selected",
            "Used with the 80 mm TAL220 and its matching replacement printed parts.",
            "Install only when building the alternate stack. Verify screw engagement and leave the load-cell gauge area clear.",
            "cad/stl/mini/TAL220/manifest.json",
            [piece(screw(diameter, length, (x + i * 10, -99, length), 2, -1), STEEL, MATTE_STEEL) for i in range(4)],
            [0, 0, 0], "bench")
    add("labels-and-cases", "Tote, case and location labels", "bench", "bench", "1 printed sheet set",
        "Print the QR identifiers for the two totes, two case identities, six shelf bays and two location signs.",
        "Attach tote IDs to the short sides; put SKU identifiers on the cases. Shelf and staging signs are separate from the hardware.",
        "labels/stocktrace_labels.pdf", [piece(block(143,-110,1,28,17,1), PAPER),
              piece(block(158,-108,1.8,25,15,1), PAPER), piece(block(147,-110,2.2,8,8,.3), DARK)], [0,0,0], "bench")


def options(assembly):
    add = assembly.add
    x, y = -207, -41
    add("camera-module", "Camera Module 3", "roadmap", "proposed", 1,
        "Forward-facing camera option for path and shelf sensing. This board envelope is illustrated off-cart.",
        "Mount to a future lens bracket, clear of the totes and handle. Link to a Pi 5 camera port with the matching ribbon.",
        "docs/store-hardware.md", [piece(block(x,y,3,25,24,2.2), "#497a66"),
              piece(block(x,y,6,10,10,4), GRAPHITE), piece(mini.cyl(8.6,8,10,"z",(x,y,0)), DARK),
              piece(mini.cyl(4,10,10.4,"z",(x,y,0)), "#78aeb2")], [0,0,0], "roadmap")
    add("camera-ribbon", "Pi 5 camera ribbon", "roadmap", "proposed", 1,
        "Matched ribbon cable for the Camera Module 3 and Pi 5 camera connector.",
        "Route clear of the weighing platforms and bar wires. The finished mount needs strain relief and minimum bend radius.",
        "docs/store-hardware.md", [piece(block(x,-64,1.4,16,22,.4), "#d2b69c"),
               piece(block(x,-74,1.7,16,3,.5), BLUE), piece(block(x,-53,1.7,16,3,.5), BLUE)], [0,0,0], "roadmap")
    x, y = -202, 41
    add("ai-hat", "Raspberry Pi AI HAT+ accelerator", "roadmap", "proposed", 1,
        "Optional Hailo accelerator for supported compiled camera models. The browser models this as a separate local inference stage.",
        "The accelerator uses Pi PCIe with its own standoffs. Check cooling, board stack, and cable exits before designing a replacement lid.",
        "docs/store-hardware.md", [piece(block(x,y,4,56,66,1.65), "#594a54"), piece(block(x,y,7.2,23,28,5), STEEL,.5),
               piece(block(x+21,y,6.5,4,49,3.5), GRAPHITE), piece(block(x-21,y+13,6.5,9,13,3.5), BLUE)],
        [0,0,0], "roadmap")
    add("ai-hat-link", "Accelerator PCIe link and supports", "roadmap", "proposed", "1 link + 4 supports",
        "Future expansion-board support hardware and flat PCIe link.",
        "Place the standoffs at the matching Pi hole pattern and use the Raspberry Pi connector orientation. Clearance is unverified in the existing tub.",
        "docs/store-hardware.md", [piece(block(-231,41,1.9,10,25,1), GOLD),
              *[piece(mini.cyl(5,0,10,"z",(-226+i*16,85,0)), SILVER,.4) for i in range(4)]], [0,0,0], "roadmap")
    x, y = -194, -106
    add("servo", "Camera-tilt servo and horn", "roadmap", "proposed", 1,
        "A micro-servo example for low-load camera orientation. The documented cart uses passive wheels.",
        "Fasten the servo body to a future bracket and the horn to the camera pivot. Use bounded 50 Hz PWM on GPIO18 of a separate bench board. The optional B3 LED uses that pin on the cradle firmware.",
        "docs/store-hardware.md", [piece(block(x,y,12,24,13,24), BLUE), piece(block(x,y,15,31,13,2), BLUE),
              piece(mini.cyl(6,24,26,"z",(x-6,y,0)), SILVER,.5), piece(block(x-4,y,27,27,6,2), PAPER)],
         [0,0,0], "roadmap")
    add("servo-supply", "Servo supply and PWM harness", "roadmap", "proposed", "1 supply + harness",
        "Separate regulated supply sized for the selected servo's stall current. Signal reference is common ground.",
        "Connect PWM from the ESP32 and keep servo current off the logic rail. Validate pulse range, idle position, fault behavior and enclosure clearance on the bench.",
        "docs/store-hardware.md", [piece(block(-155,-107,7,35,21,14), DARK),
              piece(tube([(-173,-107,7),(-180,-107,3),(-180,-104,3)],.7), "#e77a61"),
              piece(tube([(-173,-110,7),(-180,-111,3),(-180,-109,3)],.7), GRAPHITE),
              piece(tube([(-180,-105,5),(-180,-97,3),(-167,-89,3)],.45), "#e4b475")], [0,0,0], "roadmap")


def export():
    if P.LOADCELL != "TAL220B":
        raise ValueError("Use the default TAL220B for this catalog. The TAL220 is illustrated off-cart.")
    assembly = Assembly()
    solids, *_ = mini.assemble()
    prox = mini.proxies()
    printed(assembly, solids)
    fasteners(assembly)
    electronics(assembly, prox)
    wiring(assembly, prox)
    label_stand(assembly)
    peripherals(assembly)
    options(assembly)
    assembly.write()


if __name__ == "__main__":
    export()
