"""
StockTrace MINI DEMO CART -- PROTOTYPE.  All dimensions in millimetres.

A desk-size printable cart that holds the REAL electronics of the StockTrace cradle:
Raspberry Pi 5, ESP32-DevKitC V4, 2x HX711 breakout, 2x TAL220 bar load cell (slots S1/S2),
2x 5 mm slot LED, plus two mini totes (T01/T02) and bay QR holders.

Every value is tagged:
  VERIFIED   -> read from a cited datasheet / official drawing (URL in the note)
  ASSUMPTION -> not in any official source we could find; a reasonable default. CONFIRM.
  MEASURE    -> varies by vendor/unit; measure YOUR part and edit the value.
  DESIGN     -> our own design choice (change freely).

Build:  ./cad/build_mini.sh          (STL -> cad/stl/mini/, PNG -> cad/previews/mini/)
Env overrides used by the pressure test (never edit by hand):
  MINI_CLEAR_DELTA   added to FIT_CLEAR (e.g. -0.2 / +0.2)
  MINI_LOADCELL      TAL220B (default) or TAL220

Electronics layout = Pulse's layout A in cad/electronics_fit.json (read-only here; board placements,
port positions and lead passthroughs are read from it at build time and cross-checked).
"""
import os
from collections import OrderedDict

PARAMS = OrderedDict()
STATUSES = ("VERIFIED", "ASSUMPTION", "MEASURE", "DESIGN")

_OVR = {}
for _kv in filter(None, os.environ.get("MINI_OVERRIDE", "").split(";")):   # mutation tests only
    _k, _v = _kv.split("=", 1); _OVR[_k.strip()] = eval(_v)

def P(name, value, status, note):
    assert status in STATUSES, status
    if name in _OVR: value = _OVR[name]
    PARAMS[name] = dict(value=value, status=status, note=note)
    return value

# ------------------------------------------------------------------ sources
SRC_PI5_MECH = "https://datasheets.raspberrypi.com/rpi5/raspberry-pi-5-mechanical-drawing.pdf"
SRC_PI5_COOLER = "https://datasheets.raspberrypi.com/cooling/raspberry-pi-active-cooler-product-brief.pdf"
SRC_ESP32_DIM = "https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf"
SRC_ESP32_GUIDE = "https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html"
SRC_HX711_BRD = "https://cdn.sparkfun.com/assets/e/d/3/9/e/SparkFun_HX711_Load_Cell_v11.zip (SparkFun_HX711_Load_Cell.brd, Eagle board outline + STAND-OFF elements)"
SRC_HX711_PAGE = "https://www.sparkfun.com/sparkfun-load-cell-amplifier-hx711.html"
SRC_TAL220_DS = "https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf"
SRC_TAL220B_DS = "https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf"
SRC_INSERT = "https://www.cnckitchen.com/s/CNCKitchen_Heat-Set-Insert-Dimensions-and-Design-Guidelines.pdf"
SRC_LED = "https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf (Kingbright WP7113, T-1 3/4 5 mm lamp)"
SRC_ISO4762 = "ISO 4762 socket head cap screw (M3 dk 5.5 k 3; M4 dk 7 k 4; M5 dk 8.5 k 5)"
SRC_ISO273 = "ISO 273 medium clearance holes (M2.5 2.9, M3 3.4, M4 4.5, M5 5.5)"

# ---------------------------------------------------------------- printer
BED = P("BED_XYZ", (220.0, 220.0, 250.0), "ASSUMPTION", "printer build volume; Rahul has not told us his printer. Change and rebuild; the bed check uses this")
NOZZLE = P("NOZZLE", 0.4, "ASSUMPTION", "nozzle diameter")
MIN_WALL = P("MIN_WALL", 1.6, "DESIGN", "minimum printed wall = 4 lines of a 0.4 nozzle; checked on every wall param")
_CLEAR_DELTA = float(os.environ.get("MINI_CLEAR_DELTA", "0"))
FIT_CLEAR = P("FIT_CLEAR", round(0.4 + _CLEAR_DELTA, 3), "DESIGN", "clearance per side for boards in pockets, tote in its seat, port windows (0.3-0.5 typical; pressure-tested at +/-0.2)")
PLA_DENSITY = P("PLA_DENSITY", 1.24, "ASSUMPTION", "g/cm3, generic PLA; filament grams are an ESTIMATE")
INFILL = P("INFILL", 0.20, "DESIGN", "infill fraction used for the gram estimate")
SHELL_T = P("SHELL_T", 0.9, "DESIGN", "solid shell thickness used for the gram estimate (2 perimeters / 4-5 top+bottom layers)")
FLOW_MM3_S = P("FLOW_MM3_S", 8.0, "ASSUMPTION", "average extrusion rate for the print-time ESTIMATE (conservative PLA, 0.4 nozzle)")

# ---------------------------------------------------------------- fasteners
CLEAR_HOLE = {"M2.5": 2.9, "M3": 3.4, "M4": 4.5, "M5": 5.5}
P("CLEAR_HOLES", CLEAR_HOLE, "DESIGN", SRC_ISO273)
CAP_HEAD = {"M3": (5.5, 3.0), "M4": (7.0, 4.0), "M5": (8.5, 5.0)}   # (dk, k)
P("CAP_HEAD", CAP_HEAD, "VERIFIED", SRC_ISO4762)
INSERT_M3_HOLE = P("INSERT_M3_HOLE", 4.0, "VERIFIED", SRC_INSERT + " (M3 x 5.7: hole D2 4.0)")
INSERT_M3_OD = P("INSERT_M3_OD", 4.6, "VERIFIED", SRC_INSERT + " (M3 x 5.7: insert D1 4.6)")
INSERT_M3_L = P("INSERT_M3_L", 5.7, "VERIFIED", SRC_INSERT + " (M3 x 5.7: L 5.7)")
INSERT_M3_DEPTH = P("INSERT_M3_DEPTH", 5.7 + 1.0, "VERIFIED", SRC_INSERT + " (blind hole min L + 1 mm)")
INSERT_MIN_WALL = P("INSERT_MIN_WALL", 1.6, "VERIFIED", SRC_INSERT + " (M3: W 1.6)")
INSERT_HOLE_COMP = P("INSERT_HOLE_COMP", 0.2, "ASSUMPTION", "printed holes shrink; CNC Kitchen found ~4.2 mm in CAD best for its M3 insert. Print a test hole and adjust")
INSERT_BOSS_OD = P("INSERT_BOSS_OD", 8.0, "DESIGN", ">= insert OD 4.6 + 2 x 1.6 min wall = 7.8")
SELF_TAP_M25 = P("SELF_TAP_M25", 2.2, "DESIGN", "pilot hole for an M2.5 screw cut straight into PLA (board standoffs)")

# ---------------------------------------------------------------- Raspberry Pi 5
PI_L = P("PI_L", 85.0, "VERIFIED", SRC_PI5_MECH + " (85)")
PI_W = P("PI_W", 56.0, "VERIFIED", SRC_PI5_MECH + " (56)")
PI_PCB_T = P("PI_PCB_T", 1.6, "ASSUMPTION", "PCB thickness; not dimensioned on the Pi 5 drawing (1.6 is the usual Pi board stock)")
PI_HOLES = P("PI_HOLES", ((3.5, 3.5), (61.5, 3.5), (3.5, 52.5), (61.5, 52.5)), "VERIFIED", SRC_PI5_MECH + " (3.5 from edges, 58 x 49 pattern)")
PI_HOLE_D = P("PI_HOLE_D", 2.7, "VERIFIED", SRC_PI5_MECH + " (Ø2.7). M2.5 screw is the usual convention for a 2.7 hole, not stated on the drawing")
PI_PAD_D = P("PI_PAD_D", 6.0, "VERIFIED", SRC_PI5_MECH + " (6 mm pad around each hole) -> standoff top OD")
PI_USBC_X = P("PI_USBC_X", 11.2, "VERIFIED", SRC_PI5_MECH + " (USB-C centre 11.2 from left edge)")
PI_HDMI_X = P("PI_HDMI_X", (25.8, 39.2), "VERIFIED", SRC_PI5_MECH + " (micro HDMI 0/1 centres 25.8, 39.2)")
PI_USBA_Y = P("PI_USBA_Y", (47.0, 29.1), "VERIFIED", SRC_PI5_MECH + " (USB stack centres 47, 29.1 from bottom edge)")
PI_ETH_Y = P("PI_ETH_Y", 10.2, "VERIFIED", SRC_PI5_MECH + " (Ethernet centre 10.2)")
PI_PORT_OVERHANG = P("PI_PORT_OVERHANG", 3.0, "VERIFIED", SRC_PI5_MECH + " (USB/Ethernet stand 3 mm past the board edge)")
PI_USB_STACK = P("PI_USB_STACK", (17.5, 14.5, 16.0), "ASSUMPTION", "USB-A double-stack proxy (depth, width, height above PCB); heights not on the Pi 5 drawing; MEASURE")
PI_ETH_BLOCK = P("PI_ETH_BLOCK", (21.5, 16.0, 13.5), "ASSUMPTION", "RJ45 proxy (depth, width, height); MEASURE")
PI_EDGE_PORT = P("PI_EDGE_PORT", (9.0, 7.5, 3.5), "ASSUMPTION", "USB-C / micro-HDMI receptacle proxy (width, depth, height)")
PLUG_USBC = P("PLUG_USBC", (12.35, 6.5), "VERIFIED", "USB Type-C plug overmold max width x thickness, USB Type-C Cable and Connector Spec Fig 3-11 (via https://electronics.stackexchange.com/questions/475901 ; spec PDF https://e2e.ti.com/cfs-file/__key/communityserver-discussions-components-files/196/USB-Type_2D00_C-Spec-R2.4-_2D00_-October-2024.pdf). Some real cables are bigger (13.0 x 7.4 reported)")
PLUG_MICROB = P("PLUG_MICROB", (10.6, 8.5), "ASSUMPTION", "micro-B plug body envelope commonly cited from Micro-USB spec Fig 4-4/4-5 (https://xemstudio.com/objects/cable-and-plug-sizes/); spec figure not read directly")
PLUG_MICROHDMI = P("PLUG_MICROHDMI", (11.5, 7.0), "ASSUMPTION", "micro-HDMI plug body; no spec figure found. MEASURE your cable")
PLUG_USBA = P("PLUG_USBA", (16.0, 8.0), "ASSUMPTION", "USB-A plug body max (xemstudio sheet); only matters if a jack sits behind the wall face")
CUT_USBC = P("CUT_USBC", (14.0, 8.5), "DESIGN", "USB-C window (w, h) >= plug body + 2 x 0.6")
CUT_MICROHDMI = P("CUT_MICROHDMI", (13.0, 8.5), "DESIGN", "each micro-HDMI window, merged into one slot")
CUT_MICROB = P("CUT_MICROB", (12.4, 10.0), "DESIGN", "ESP32 micro-USB window >= 12 x 9.5 (Sentinel) and >= plug body + 2 x 0.6")
CUT_JACK_CLEAR = P("CUT_JACK_CLEAR", 0.5, "DESIGN", "per-side clearance for flush jacks (USB-A, Ethernet): window = jack + 2 x this")
PI_STANDOFF_H = P("PI_STANDOFF_H", 5.0, "DESIGN", "PCB bottom above tub floor (room for through-hole pins and the microSD under the board)")
COOLER = P("COOLER", (63.5, 42.5, 13.7), "VERIFIED", SRC_PI5_COOLER + " (63.50 x 42.50, 13.70 tall)")
COOLER_XY = P("COOLER_XY", (4.0, 7.0), "ASSUMPTION", "cooler corner position on the board for the proxy; the brief gives size only. Stays inside the board outline")
FAN_CLEAR = P("FAN_CLEAR", 6.0, "DESIGN", "free air above the cooler before the deck underside")

# ---------------------------------------------------------------- ESP32-DevKitC V4
ESP_PCB = P("ESP_PCB", (48.26, 27.94), "VERIFIED", SRC_ESP32_DIM + " (PCB 48.26 x 27.94)")
ESP_ANT_OVER = P("ESP_ANT_OVER", 6.04, "VERIFIED", SRC_ESP32_DIM + " (module antenna 6.04 past PCB edge, 18.00 wide)")
ESP_MODULE_W = P("ESP_MODULE_W", 18.0, "VERIFIED", SRC_ESP32_DIM + " (18.00)")
ESP_ROW_PITCH = P("ESP_ROW_PITCH", 25.40, "VERIFIED", SRC_ESP32_DIM + " (header rows 25.40 apart, 2.54 pitch)")
ESP_PCB_T = P("ESP_PCB_T", 1.6, "ASSUMPTION", "PCB thickness, not on the Espressif drawing")
ESP_MODULE_H = P("ESP_MODULE_H", 3.2, "ASSUMPTION", "WROOM module height above PCB for the proxy")
ESP_USB = P("ESP_USB", (8.0, 6.0, 3.0, 1.0), "ASSUMPTION", "micro-USB receptacle proxy (width, depth, height, overhang past PCB edge); MEASURE")
ESP_HEADER_BELOW = P("ESP_HEADER_BELOW", 8.5, "MEASURE", "header plastic + pin tails below the PCB (pins point down on stock DevKitC); MEASURE yours")
ESP_JUMPER_KEEPOUT = P("ESP_JUMPER_KEEPOUT", 20.0, "DESIGN", "free height under the PCB for female Dupont jumpers on the pins")
ESP_VARIANT = P("ESP_VARIANT", "DevKitC V4 (WROOM-32/32E)", "MEASURE", "other ESP32 dev boards (30-pin DOIT, DevKitC-1/S3) have different sizes; this pocket is ONLY for DevKitC V4. " + SRC_ESP32_GUIDE)

# ---------------------------------------------------------------- HX711 breakout
HX_PCB = P("HX_PCB", (30.48, 22.86), "VERIFIED", SRC_HX711_BRD + " -> 30.48 x 22.86 (SparkFun SEN-13879). Generic green HX711 boards differ: MEASURE")
HX_HOLES = P("HX_HOLES", ((2.54, 2.54), (27.94, 2.54), (2.54, 20.32), (27.94, 20.32)), "VERIFIED", SRC_HX711_BRD + " (4 STAND-OFF at 25.4 x 17.78)")
HX_PCB_T = P("HX_PCB_T", 1.6, "ASSUMPTION", "PCB thickness")
HX_KEEPOUT_UP = P("HX_KEEPOUT_UP", 12.0, "DESIGN", "space above the board for soldered wires / header + Dupont")
HX_STANDOFF_H = P("HX_STANDOFF_H", 3.0, "DESIGN", "board bottom above floor (layout A z_pcb 3)")
HX_PILOT = P("HX_PILOT", 2.6, "DESIGN", "self-tap pilot for M3 into PLA (board holes are 3.3)")
HX_IS_SPARKFUN = P("HX_IS_SPARKFUN", True, "MEASURE", "True = SparkFun SEN-13879 (4 corner holes). If yours is a generic board, set HX_PCB to your size; the pocket rails + zip-tie slot still hold it")

# ---------------------------------------------------------------- load cells (same values as cad/params.py)
LOADCELLS = {
    "TAL220": dict(L=80.0, W=12.7, H=12.7, holes=(5.0, 20.0), free_thread="M4", fixed_thread="M5",
                   cable_len=250.0, capacity_kg=10, src=SRC_TAL220_DS + " (80 x 12.7 x 12.7; holes 5 and 5+15 from each end; 2xM4 force end, 2xM5 cable end)"),
    "TAL220B": dict(L=55.0, W=12.7, H=12.7, holes=(7.5,), free_thread="M5", fixed_thread="M5",
                    cable_len=200.0, capacity_kg=5, src=SRC_TAL220B_DS + " (55 x 12.7 x 12.7; 40 c-c holes, 2xM5)"),
}
LOADCELL = P("MINI_LOADCELL", os.environ.get("MINI_LOADCELL", "TAL220B"), "MEASURE", "TAL220B (55 mm, 5 kg) is the default for the mini (Pulse ELECTRONICS_FIT.md); TAL220 (80 mm) also builds. Read the label on yours")
P("TAL220_DIMS", LOADCELLS["TAL220"]["src"], "VERIFIED", SRC_TAL220_DS)
P("TAL220B_DIMS", LOADCELLS["TAL220B"]["src"], "VERIFIED", SRC_TAL220B_DS)
CELL_DEFLECTION = P("CELL_DEFLECTION", "unknown", "MEASURE", "full-scale deflection is NOT in either datasheet; the overload-stop gap assumes << 1 mm at demo loads. Check reading stays linear with your heaviest tote")
BLOCK_LEN = P("BLOCK_LEN", 25.0, "DESIGN", "pedestal / platform spacer length along the bar (covers both holes of a TAL220 end, stops before the gauge zone)")
BLOCK_W = P("BLOCK_W", 22.0, "DESIGN", "pedestal / spacer width across the bar")
CHANNEL_DEPTH = P("CHANNEL_DEPTH", 1.5, "DESIGN", "bar sits this deep in a locating channel (anti-rotation)")
CHANNEL_CLEAR = P("CHANNEL_CLEAR", 0.4, "DESIGN", "total side play of the bar in its channel")
PEDESTAL_H = P("PEDESTAL_H", 5.0, "DESIGN", "fixed-end pedestal height on the deck -> bar floats 3.5 mm above the deck")
SPACER_H = P("SPACER_H", 4.0, "DESIGN", "free-end spacer under the platform -> 2.5 mm air between bar top and platform")
STOP_GAP = P("STOP_GAP", 1.0, "DESIGN", "overload stop: platform corners land on deck posts after this much travel")
STOP_POST = P("STOP_POST", 6.0, "DESIGN", "square overload-stop post size")

# ---------------------------------------------------------------- 5 mm LED
LED_D = P("LED_D", 5.0, "VERIFIED", SRC_LED + " (body Ø5.0)")
LED_FLANGE_D = P("LED_FLANGE_D", 5.9, "VERIFIED", SRC_LED + " (flange Ø5.9, 1.0 thick)")
LED_LEN = P("LED_LEN", 8.6, "VERIFIED", SRC_LED + " (8.6 body incl. flange)")
LED_TYPE = P("LED_TYPE", "single 5 mm LED + 330 ohm resistor", "VERIFIED", "firmware/WIRING.md: GPIO27 (S1) / GPIO14 (S2) -> 330 ohm -> LED, ordinary single LEDs (no WS2812)")
LED_KEEPOUT = P("LED_KEEPOUT", (9.0, 10.0), "DESIGN", "free zone under each LED (diameter, depth): bend the legs flat under the deck; the 330 ohm resistor sits inline in the harness, not under the LED")

# ---------------------------------------------------------------- mini totes (DESIGN, scaled for the demo)
TOTE_BASE = P("TOTE_BASE", (84.0, 76.0), "DESIGN", "mini tote outside base (x, y)")
TOTE_RIM = P("TOTE_RIM", (90.0, 82.0), "DESIGN", "mini tote outside top (x, y), tapered like a real tote")
TOTE_H = P("TOTE_H", 60.0, "DESIGN", "mini tote height")
TOTE_WALL = P("TOTE_WALL", 2.0, "DESIGN", "tote wall / floor (5 lines at 0.4)")
TOTE_HANDLE = P("TOTE_HANDLE", (30.0, 9.0), "DESIGN", "end hand-hole (width, straight height) with a 45 deg peaked top (no bridge)")
TOTE_LABEL = P("TOTE_LABEL", (2.6, 1.0), "DESIGN", "raised T01/T02 pixel size and raise height on the front face (5x7 font -> 18 mm tall)")
TOTE_MIN_MASS_G = P("TOTE_MIN_MASS_G", (100, 150), "DESIGN", "empty tote floor / target: firmware MIN_LOAD_G 50 g treats lighter as an empty slot; tare tolerance +/-15 g -> aim >= 150 g")
COIN = P("COIN", (21.21, 1.95, 5.000), "VERIFIED", "US nickel diameter, thickness, mass: https://www.usmint.gov/learn/coin-and-medal-programs/coin-specifications")
BALLAST_WELLS = P("BALLAST_WELLS", (3, 2, 5), "DESIGN", "coin wells in the tote floor (cols, rows, coins per well) -> 30 nickels = 150 g; any dense ballast (steel nuts, washers) also works; WEIGH the finished tote")
WELL_CLEAR = P("WELL_CLEAR", 0.3, "DESIGN", "radial clearance coin to well")
BALLAST_COVER_T = P("BALLAST_COVER_T", 1.6, "DESIGN", "drop-in cover plate over the wells (glue or tape it to make it permanent)")
TOTE_MASS_MEASURE = P("TOTE_MASS_MEASURE", "MEASURE", "MEASURE", "the app seed calibratedMassG must be replaced by the WEIGHED mass of each finished tote (T01, T02)")

# ---------------------------------------------------------------- platform (weigh plate)
SEAT_CLEAR = FIT_CLEAR
LIP_WALL = P("LIP_WALL", 2.4, "DESIGN", "corner lip wall")
LIP_H = P("LIP_H", 5.0, "DESIGN", "corner lip height (tote taper checked against it)")
LIP_LEG = P("LIP_LEG", 16.0, "DESIGN", "corner lip leg length")
PLATE_MARGIN = P("PLATE_MARGIN", 1.0, "DESIGN", "plate beyond the lips")
PLATE_T_MIN = P("PLATE_T_MIN", 6.0, "DESIGN", "plate thickness; grows if a counterbore needs it (>= 1.5 mm under the screw head)")
PLATFORM_GAP = P("PLATFORM_GAP", 8.0, "DESIGN", "air between the S1 and S2 platforms (they must never touch)")

# ---------------------------------------------------------------- chassis
WALL = P("WALL", 2.0, "DESIGN", "tub wall (5 lines); 2.0 = electronics_fit.json bay_wall, so the Pi USB/Ethernet jacks (3.0 overhang) end flush with the outer face")
FLOOR = P("FLOOR", 2.4, "DESIGN", "tub floor")
DECK_T = P("DECK_T", 4.0, "DESIGN", "deck (lid) thickness")
EDGE = P("EDGE", 6.0, "DESIGN", "deck beyond the platforms at the ends")
FRONT_STRIP = P("FRONT_STRIP", 22.0, "DESIGN", "deck strip in front of the platforms (LEDs + S1/S2 labels)")
REAR_STRIP = P("REAR_STRIP", 22.0, "DESIGN", "deck strip behind the platforms (vents, screws)")
TUB_H = P("TUB_H", 40.0, "DESIGN", "tub height incl. floor -> 37.6 interior (>= 31 required: Pi + cooler + air 25.6, LED leads above the Pi)")
BOSS_INSET = P("BOSS_INSET", 5.5, "DESIGN", "deck-screw boss centre from the outside faces")
CENTER_PILLAR_Y = P("CENTER_PILLAR_Y", 20.0, "DESIGN", "two centre pillars at x=0, y=+/-this carry the deck under the pedestals")
VENT = P("VENT", (2.5, 6.0), "DESIGN", "vent slot width and pitch (deck + floor over/under the Pi)")
ZIP_SLOT = P("ZIP_SLOT", (3.2, 1.8), "ASSUMPTION", "zip-tie tunnel (for a 2.5 x 1 mm tie, the common small size)")
ROOF_RISE = P("ROOF_RISE", 6.0, "DESIGN", "wall windows get 45 deg shoulders this tall so the printed bridge over a window is shorter (full peak on narrow windows)")
MID_BOSS_X = P("MID_BOSS_X", -70.0, "DESIGN", "x of the two mid-wall deck screws (clear of the S1 LED and the HX711 wire-bend zone)")
LED_BEZEL = P("LED_BEZEL", (10.0, 2.0), "DESIGN", "raised ring round each LED on the deck (OD, height)")
LABEL_PX = P("LABEL_PX", (1.2, 0.6), "DESIGN", "deck S1/S2 engraving pixel size and depth (5x7 font)")
HANDLE_SCREW_Y = P("HANDLE_SCREW_Y", 30.0, "DESIGN", "handle screws at y = +/-this on the LEFT end wall (right wall carries the Pi/ESP32 ports)")
LEAD_HOLE = P("LEAD_HOLE", 6.0, "DESIGN", "deck pass-through per load-cell lead (electronics_fit.json uses 6 mm grommet holes)")
LEAD_OD = P("LEAD_OD", 2.0, "ASSUMPTION", "4 x 0.8 mm wire lead bundle (electronics_fit.json ESTIMATE)")
ESP_PEDESTAL = P("ESP_PEDESTAL", (34.0, 16.0), "DESIGN", "central ESP32 pedestal (length along board, width <= 18 between pin rows); height = layout z_pcb 21")
ESP_TAPE = P("ESP_TAPE", "double-sided foam tape on the pedestal", "DESIGN", "DevKitC V4 has NO mounting holes (Espressif drawing); tape + the plugged USB cable hold it")

# ---------------------------------------------------------------- wheels + handle
WHEEL_D = P("WHEEL_D", 30.0, "DESIGN", "printed wheel diameter")
WHEEL_W = P("WHEEL_W", 8.0, "DESIGN", "wheel width")
WHEEL_HUB = P("WHEEL_HUB", (9.0, 1.0), "DESIGN", "hub spacer on the wheel (OD, length) so the rim clears the axle boss")
AXLE_BOSS = P("AXLE_BOSS", (9.0, 5.0), "DESIGN", "axle boss on the tub wall (OD, length); M3 insert inside")
AXLE_SCREW = P("AXLE_SCREW", "M3 x 16 (shoulder screw better)", "DESIGN", "wheel turns on the screw shank; a plain M3 is fine for a desk demo")
WHEEL_INSET = P("WHEEL_INSET", 22.0, "DESIGN", "wheel axle distance from each end")
GROUND_CLEAR = P("GROUND_CLEAR", 6.0, "DESIGN", "tub bottom above the table")
HANDLE_H = P("HANDLE_H", 60.0, "DESIGN", "push-handle top above the deck")
HANDLE_T = P("HANDLE_T", 6.0, "DESIGN", "handle plate thickness (printed flat)")
HANDLE_POST = P("HANDLE_POST", 9.0, "DESIGN", "handle post / bar width")

# ---------------------------------------------------------------- bay QR holder
QR_SIZES = P("QR_SIZES", (41.0, 62.0), "DESIGN", "label pockets: 41 = a ~40 mm QR (reprint smaller); 62 = the 2.4 in (61 mm) QR in labels/stocktrace_labels.pdf, trimmed")
QR_POCKET_DEPTH = P("QR_POCKET_DEPTH", 0.8, "DESIGN", "label pocket depth (paper + tape)")
QR_TILT = P("QR_TILT", 70.0, "DESIGN", "label face angle from the table (deg)")
