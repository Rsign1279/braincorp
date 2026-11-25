"""
StockTrace two-slot tote cradle -- ALL dimensions live here (millimetres, grams).

Every value is tagged:
  VERIFIED  -> read from a cited datasheet / product page (URL given)
  ESTIMATE  -> guessed from the concept photo; REPLACE with a team measurement
  DESIGN    -> our own design choice (not a measurement; change freely)

Edit a value, then run:  ./cad/build.sh   (regenerates every STL + preview)
"""
from collections import OrderedDict

PARAMS = OrderedDict()

def P(name, value, status, note):
    assert status in ("VERIFIED", "ESTIMATE", "DESIGN"), status
    PARAMS[name] = dict(value=value, status=status, note=note)
    return value

SRC_TAL220_PAGE = "https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html"
SRC_TAL220_DS   = "https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf"
SRC_TAL220B_PAGE = "https://www.sparkfun.com/load-cell-5kg-straight-bar-tal220b.html"
SRC_TAL220B_DS  = "https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf"
SRC_ISO4762 = "ISO 4762 socket head cap screw head sizes (M4: dk 7.0 k 4.0; M5: dk 8.5 k 5.0)"

# ---------------------------------------------------------------- load cell
# Default = SparkFun SEN-13329 "Load Cell - 10kg, Straight Bar (TAL220)".
# NOTE: SparkFun's TAL220B (SEN-14729) is the 5 kg, 55 mm bar with ONE M5 hole per end.
# Spacers for it are also generated (suffix _TAL220B). Pick the one you actually own.
LOADCELL_MODEL = P("LOADCELL_MODEL", "TAL220", "DESIGN", "default cell: TAL220 10 kg (SEN-13329); TAL220B variant also built")

LOADCELLS = {
    "TAL220": dict(
        capacity_kg=P("TAL220_CAPACITY_KG", 10, "VERIFIED", SRC_TAL220_PAGE),
        L=P("TAL220_L", 80.0, "VERIFIED", SRC_TAL220_DS + " (drawing: 80)"),
        W=P("TAL220_W", 12.7, "VERIFIED", SRC_TAL220_DS + " (drawing: 12.7)"),
        H=P("TAL220_H", 12.7, "VERIFIED", SRC_TAL220_DS + " (drawing: 12.7)"),
        # hole centres measured from the bar end, per end
        holes_from_end=P("TAL220_HOLES_FROM_END", (5.0, 20.0), "VERIFIED", SRC_TAL220_DS + " (drawing: 5 + 15 from each end)"),
        free_end_thread=P("TAL220_FORCE_END_THREAD", "M4", "VERIFIED", SRC_TAL220_DS + " (2xM4 at force-arrow end) / " + SRC_TAL220_PAGE),
        fixed_end_thread=P("TAL220_CABLE_END_THREAD", "M5", "VERIFIED", SRC_TAL220_DS + " (2xM5 at cable end) / " + SRC_TAL220_PAGE),
        cable_len=P("TAL220_CABLE_LEN", 250.0, "VERIFIED", SRC_TAL220_PAGE + " (250 mm wire)"),
    ),
    "TAL220B": dict(
        capacity_kg=P("TAL220B_CAPACITY_KG", 5, "VERIFIED", SRC_TAL220B_PAGE + " (SparkFun sells only 5 kg TAL220B)"),
        L=P("TAL220B_L", 55.0, "VERIFIED", SRC_TAL220B_DS + " (drawing: 55)"),
        W=P("TAL220B_W", 12.7, "VERIFIED", SRC_TAL220B_DS + " (drawing: 12.7)"),
        H=P("TAL220B_H", 12.7, "VERIFIED", SRC_TAL220B_DS + " (drawing: 12.7)"),
        # drawing gives 40 mm hole-to-hole on a 55 mm bar, drawn symmetric -> (55-40)/2 = 7.5
        holes_from_end=P("TAL220B_HOLES_FROM_END", (7.5,), "VERIFIED", SRC_TAL220B_DS + " (40 c-c on 55 bar, symmetric as drawn -> 7.5 derived)"),
        free_end_thread=P("TAL220B_FREE_END_THREAD", "M5", "VERIFIED", SRC_TAL220B_DS + " (2xM5)"),
        fixed_end_thread=P("TAL220B_CABLE_END_THREAD", "M5", "VERIFIED", SRC_TAL220B_DS + " (2xM5)"),
        cable_len=P("TAL220B_CABLE_LEN", 200.0, "VERIFIED", SRC_TAL220B_PAGE + " (200 mm wire)"),
    ),
}

# --------------------------------------------------------------- fasteners
CLEARANCE = {"M4": 4.5, "M5": 5.5}           # ISO 273 medium-fit clearance
P("CLEAR_M4", 4.5, "DESIGN", "ISO 273 medium clearance hole for M4")
P("CLEAR_M5", 5.5, "DESIGN", "ISO 273 medium clearance hole for M5")
CBORE = {  # (diameter, depth) for socket-head cap screw heads
    "M4": (P("CBORE_M4_D", 8.0, "DESIGN", "head dk 7.0 + 1.0; " + SRC_ISO4762),
           P("CBORE_M4_DEPTH", 4.5, "DESIGN", "head k 4.0 + 0.5")),
    "M5": (P("CBORE_M5_D", 9.5, "DESIGN", "head dk 8.5 + 1.0; " + SRC_ISO4762),
           P("CBORE_M5_DEPTH", 5.5, "DESIGN", "head k 5.0 + 0.5")),
}
WOOD_SCREW_HOLE = P("WOOD_SCREW_HOLE", 4.2, "DESIGN", "clearance for #8 / 4 mm wood screw")
WOOD_SCREW_CSK = P("WOOD_SCREW_CSK_D", 8.5, "DESIGN", "countersink diameter, 90 deg")
SMALL_SCREW_HOLE = P("SMALL_SCREW_HOLE", 3.6, "DESIGN", "clearance for #6 / 3.5 mm wood screw")
SMALL_SCREW_CSK = P("SMALL_SCREW_CSK_D", 7.0, "DESIGN", "countersink diameter, 90 deg")

# ------------------------------------------------------- load-cell spacers
SPACER_BODY_H = P("SPACER_BODY_H", 12.0, "DESIGN", "total spacer thickness incl. locating channel")
SPACER_CHANNEL_DEPTH = P("SPACER_CHANNEL_DEPTH", 2.0, "DESIGN", "bar sits 2 mm into a channel (anti-rotation)")
SPACER_CHANNEL_CLEAR = P("SPACER_CHANNEL_CLEAR", 0.4, "DESIGN", "total side clearance of bar in channel")
SPACER_W = P("SPACER_W", 50.0, "DESIGN", "spacer width across the bar")
SPACER_END_MARGIN = P("SPACER_END_MARGIN", 5.0, "DESIGN", "spacer stops this far past the inner bolt hole, so the gauge zone is free")
SPACER_MIN_LEN = P("SPACER_MIN_LEN", 22.0, "DESIGN", "minimum spacer length (room for 4 screws)")
# => flex gap (bar to deck, bar to plate) = SPACER_BODY_H - SPACER_CHANNEL_DEPTH
FLEX_GAP = SPACER_BODY_H - SPACER_CHANNEL_DEPTH

# ------------------------------------------------------------ cart (ESTIMATE)
DECK_L = P("DECK_L", 1000.0, "ESTIMATE", "cart top deck length (photo); MEASURE")
DECK_W = P("DECK_W", 550.0, "ESTIMATE", "cart top deck width/depth (photo); MEASURE")
DECK_T = P("DECK_T", 19.0, "ESTIMATE", "cart top deck thickness, looks like plywood (photo); MEASURE")
DECK_LIP_H = P("DECK_LIP_H", 0.0, "ESTIMATE", "raised lip around deck edge, none visible in photo; MEASURE")
ATTACH_METHOD = P("ATTACH_METHOD", "wood screws into deck", "ESTIMATE", "how the cradle fixes to the cart (screws/clamps/straps/bolts); CONFIRM")

# ------------------------------------------------------------ totes (ESTIMATE)
TOTE_RIM_L = P("TOTE_RIM_L", 400.0, "ESTIMATE", "tote outside length at top rim (photo); MEASURE")
TOTE_RIM_W = P("TOTE_RIM_W", 300.0, "ESTIMATE", "tote outside width at top rim (photo); MEASURE")
TOTE_BASE_L = P("TOTE_BASE_L", 360.0, "ESTIMATE", "tote outside length at base (photo); MEASURE")
TOTE_BASE_W = P("TOTE_BASE_W", 260.0, "ESTIMATE", "tote outside width at base (photo); MEASURE")
TOTE_H = P("TOTE_H", 150.0, "ESTIMATE", "tote height (photo); MEASURE")
TOTE_MASS_EMPTY_G = P("TOTE_MASS_EMPTY_G", 1000, "ESTIMATE", "empty tote mass; WEIGH")
TOTE_MASS_LOADED_G = P("TOTE_MASS_LOADED_G", 3000, "ESTIMATE", "tote + demo product mass; WEIGH (must stay < cell capacity, see README)")
TOTE_WALL = P("TOTE_WALL", 3.0, "ESTIMATE", "tote wall thickness, assembly view only")

# ----------------------------------------------------------- platform plate
PLATE_T = P("PLATE_T", 12.0, "DESIGN", "plywood platform thickness (cut, not printed)")
TOTE_CLEAR = P("TOTE_CLEAR", 3.0, "DESIGN", "gap between tote base and each corner lip")
LIP_WALL = P("LIP_WALL", 8.0, "DESIGN", "corner-lip wall thickness")
PLATE_EDGE_MARGIN = P("PLATE_EDGE_MARGIN", 6.0, "DESIGN", "plate beyond the outside of the lips")
PLATE_L = TOTE_BASE_L + 2 * (TOTE_CLEAR + LIP_WALL + PLATE_EDGE_MARGIN)   # derived from ESTIMATE
PLATE_W = TOTE_BASE_W + 2 * (TOTE_CLEAR + LIP_WALL + PLATE_EDGE_MARGIN)
SLOT_GAP = P("SLOT_GAP", 40.0, "DESIGN", "air gap between S1 and S2 platforms (they must never touch)")
PILOT_HOLE = P("PILOT_HOLE", 2.5, "DESIGN", "pilot hole marks drilled through the plate")

# -------------------------------------------------------------- corner lip
LIP_LEG = P("LIP_LEG", 45.0, "DESIGN", "length of each leg of the L, outside")
LIP_H = P("LIP_H", 20.0, "DESIGN", "lip height above plate; build.py checks the tapered tote clears it")
LIP_CBORE_D = P("LIP_CBORE_D", 7.0, "DESIGN", "counterbore for pan-head screw in lip")
LIP_SCREW_SEAT = P("LIP_SCREW_SEAT", 6.0, "DESIGN", "material left under the lip screw head (so a 16 mm screw works)")
LIP_CHAMFER = P("LIP_CHAMFER", 4.0, "DESIGN", "lead-in chamfer on the inner top edge")

# -------------------------------------------------------- cable strain clip
CABLE_OD = P("CABLE_OD", 2.0, "ESTIMATE", "load-cell lead bundle OD: 4 loose 0.8 mm wires ~2.0 (cad/ELECTRONICS_FIT.md, ESTIMATE); MEASURE")
CLIP_L = P("CLIP_L", 12.0, "DESIGN", "clip length along cable")
CLIP_WALL = P("CLIP_WALL", 2.5, "DESIGN", "material over the cable")
CLIP_TAB = P("CLIP_TAB", 10.0, "DESIGN", "screw tab length each side")
CLIP_TAB_T = P("CLIP_TAB_T", 3.0, "DESIGN", "screw tab thickness")
CLIP_SQUEEZE = P("CLIP_SQUEEZE", 0.5, "DESIGN", "channel is this much shallower than cable OD so it grips")

# --------------------------------------------------- electronics box mount
EBOX_L = P("EBOX_L", 200.0, "ESTIMATE", "project box length (photo); MEASURE")
EBOX_W = P("EBOX_W", 120.0, "ESTIMATE", "project box width (photo); MEASURE")
EBOX_H = P("EBOX_H", 75.0, "ESTIMATE", "project box height (photo); MEASURE")
STRAP_W = P("STRAP_W", 25.0, "DESIGN", "width of each hanger strap (2 per box)")
STRAP_T = P("STRAP_T", 4.0, "DESIGN", "strap wall thickness")
STRAP_FLANGE = P("STRAP_FLANGE", 22.0, "DESIGN", "top flange screwed to deck underside")
STRAP_HOOK = P("STRAP_HOOK", 12.0, "DESIGN", "bottom inward lip that carries the box")
STRAP_CLEAR = P("STRAP_CLEAR", 1.0, "DESIGN", "box clearance inside strap")

# ------------------------------------------------------------- printer
BED = P("BED_XYZ", (220.0, 220.0, 250.0), "DESIGN", "max printable size")
DECK_CABLE_HOLE = P("DECK_CABLE_HOLE", 20.0, "DESIGN", "hole drilled in deck for each load-cell lead")
LED_D = P("LED_D", 12.0, "ESTIMATE", "slot LED bezel diameter on deck front rail (photo)")

# Parts whose size depends on an ESTIMATE value get PLACEHOLDER in the filename.

# ======================================================= concept rig (Nov 18)
# Recreates Rahul's Nov 18 concept IMAGE (a render, not a photo). Every size below that is
# read off the picture is ESTIMATE and its note starts with PLACEHOLDER; it is only as good as
# the picture's proportions. Frame: x = bench length (S1 left, S2 right, seen from the aisle),
# y = depth (front/aisle = -y), z = up, floor at z = 0. Built by concept.py (called from build.py).
CONCEPT_DECK_L = P("CONCEPT_DECK_L", 1100.0, "ESTIMATE", "PLACEHOLDER bench deck length, image proportions; MEASURE")
CONCEPT_DECK_W = P("CONCEPT_DECK_W", 600.0, "ESTIMATE", "PLACEHOLDER bench deck depth, image proportions; MEASURE")
CONCEPT_DECK_T = P("CONCEPT_DECK_T", 19.0, "ESTIMATE", "PLACEHOLDER light-wood deck thickness; MEASURE")
CONCEPT_DECK_TOP_Z = P("CONCEPT_DECK_TOP_Z", 340.0, "ESTIMATE", "PLACEHOLDER deck top height above floor; the image draws a LOW bench (legs ~1.5x tote height); a real cart is likely taller; MEASURE")
CONCEPT_TUBE = P("CONCEPT_TUBE", 30.0, "ESTIMATE", "PLACEHOLDER aluminium square tube size (bench frame), modelled solid")
CONCEPT_LEG_INSET = P("CONCEPT_LEG_INSET", 15.0, "ESTIMATE", "PLACEHOLDER leg outer face inset from the deck edge")
CONCEPT_STRETCHER_Z = P("CONCEPT_STRETCHER_Z", 60.0, "ESTIMATE", "PLACEHOLDER height of the lower perimeter stretcher bottom above floor")
CONCEPT_SLAT_W = P("CONCEPT_SLAT_W", 14.0, "DESIGN", "decorative recessed slat groove width (image's strips; NOT the weighing)")
CONCEPT_SLAT_PITCH = P("CONCEPT_SLAT_PITCH", 40.0, "DESIGN", "decorative slat groove pitch")
CONCEPT_SLAT_DEPTH = P("CONCEPT_SLAT_DEPTH", 3.0, "DESIGN", "decorative slat groove depth into the deck")
CONCEPT_SLAT_KEEPOUT_Y = P("CONCEPT_SLAT_KEEPOUT_Y", 40.0, "DESIGN", "no grooves within +-this of the bar centreline (flat land for the spacers)")
CONCEPT_LED_D = P("CONCEPT_LED_D", 12.0, "ESTIMATE", "PLACEHOLDER LED bump diameter on the deck front edge (one per slot)")
CONCEPT_LED_PROUD = P("CONCEPT_LED_PROUD", 5.0, "DESIGN", "how far each LED bump stands off the deck front edge")
CONCEPT_TOTE_RIM_L = P("CONCEPT_TOTE_RIM_L", 400.0, "ESTIMATE", "PLACEHOLDER blue tote rim length (visual only)")
CONCEPT_TOTE_RIM_W = P("CONCEPT_TOTE_RIM_W", 300.0, "ESTIMATE", "PLACEHOLDER blue tote rim width (visual only)")
CONCEPT_TOTE_H = P("CONCEPT_TOTE_H", 220.0, "ESTIMATE", "PLACEHOLDER blue tote height (image); NB cradle estimate TOTE_H is 150")
CONCEPT_TOTE_FLANGE = P("CONCEPT_TOTE_FLANGE", 6.0, "DESIGN", "top rim lip stands out this far")
CONCEPT_TOTE_FLANGE_H = P("CONCEPT_TOTE_FLANGE_H", 14.0, "DESIGN", "top rim lip height")
CONCEPT_TOTE_HANDLE = P("CONCEPT_TOTE_HANDLE", (110.0, 28.0), "DESIGN", "end handle cut-out (width, height), below the rim")
CONCEPT_TOTE_LABEL_H = P("CONCEPT_TOTE_LABEL_H", 80.0, "DESIGN", "raised T01/T02 letter height on the front long face (70-90 mm)")
CONCEPT_TOTE_LABEL_RAISE = P("CONCEPT_TOTE_LABEL_RAISE", 1.5, "DESIGN", "how far the T01/T02 letters stand out from the front face")
CONCEPT_TOTE_LABEL_STROKE = P("CONCEPT_TOTE_LABEL_STROKE", 14.0, "DESIGN", "stroke thickness of the raised tote ID letters")
CONCEPT_EBOX_L = P("CONCEPT_EBOX_L", 320.0, "ESTIMATE", "PLACEHOLDER enclosure length (x); long enough that both 20 mm deck lead holes drop straight in")
CONCEPT_EBOX_W = P("CONCEPT_EBOX_W", 120.0, "ESTIMATE", "PLACEHOLDER enclosure depth (y)")
CONCEPT_EBOX_H = P("CONCEPT_EBOX_H", 75.0, "ESTIMATE", "PLACEHOLDER enclosure height (z)")
CONCEPT_EBOX_WALL = P("CONCEPT_EBOX_WALL", 3.0, "DESIGN", "enclosure wall; open top screws to the deck underside (deck = lid)")
CONCEPT_EBOX_USB_D = P("CONCEPT_EBOX_USB_D", 14.0, "DESIGN", "the ONE USB cable exit (ESP32 -> Pi), left wall facing the Pi; >= micro-B plug body diagonal (10.6 x 8.5 -> 13.6)")
CONCEPT_STANDOFF = P("CONCEPT_STANDOFF", (16.0, 2.6, 21.0), "DESIGN", "ESP32 central pedestal (width between the pin rows, unused hole, height for pins-down Dupont jumpers 20.5, cad/ELECTRONICS_FIT.md)")
CONCEPT_HX711_STANDOFF = P("CONCEPT_HX711_STANDOFF", (5.5, 2.6, 3.0), "DESIGN", "HX711 standoff (OD <= 5.59 keepout, M3 self-tap pilot, height)")
CONCEPT_ESP32_BOARD = P("CONCEPT_ESP32_BOARD", (48.26, 27.94), "VERIFIED", "ESP32-DevKitC V4 PCB, https://dl.espressif.com/dl/schematics/esp32_devkitc_v4_dimensions.pdf; no mounting holes, so it sits on a central pedestal between the pin rows")
CONCEPT_ESP32_ANT = P("CONCEPT_ESP32_ANT", 6.04, "VERIFIED", "module antenna overhang past the PCB end (overall 54.30), same drawing")
CONCEPT_HX711_BOARD = P("CONCEPT_HX711_BOARD", (30.48, 22.86), "VERIFIED", "SparkFun HX711 SEN-13879 PCB, holes +/-(12.7, 8.89) from centre (SparkFun Eagle board v11); a generic board differs: MEASURE")
CONCEPT_SHELF_GAP = P("CONCEPT_SHELF_GAP", 150.0, "ESTIMATE", "PLACEHOLDER gap between bench and shelf unit (image)")
CONCEPT_SHELF_L = P("CONCEPT_SHELF_L", 480.0, "ESTIMATE", "PLACEHOLDER shelf unit width (x)")
CONCEPT_SHELF_D = P("CONCEPT_SHELF_D", 300.0, "ESTIMATE", "PLACEHOLDER shelf unit depth (y)")
CONCEPT_SHELF_H = P("CONCEPT_SHELF_H", 400.0, "ESTIMATE", "PLACEHOLDER shelf unit post height")
CONCEPT_SHELF_TUBE = P("CONCEPT_SHELF_TUBE", 25.0, "ESTIMATE", "PLACEHOLDER shelf aluminium tube size, modelled solid")
CONCEPT_SHELF_TIER_Z = P("CONCEPT_SHELF_TIER_Z", (100.0, 300.0), "ESTIMATE", "PLACEHOLDER top-of-board height of tier B (bottom) and tier A (top)")
CONCEPT_SHELF_BOARD_T = P("CONCEPT_SHELF_BOARD_T", 15.0, "ESTIMATE", "PLACEHOLDER wood shelf thickness")
CONCEPT_SHELF_WALL = P("CONCEPT_SHELF_WALL", (9.0, 45.0), "DESIGN", "tray side/back wall and divider (thickness, height)")
CONCEPT_SHELF_LIP_H = P("CONCEPT_SHELF_LIP_H", 25.0, "DESIGN", "low front lip height (bay label engraved on its face)")
CONCEPT_QR_PLAQUE = P("CONCEPT_QR_PLAQUE", (55.0, 55.0, 1.5), "DESIGN", "recessed QR-label plaque per bay (w, d, depth)")
CONCEPT_LABEL_PIXEL = P("CONCEPT_LABEL_PIXEL", 2.5, "DESIGN", "bay label 5x7 pixel-font cell size")
CONCEPT_LABEL_DEPTH = P("CONCEPT_LABEL_DEPTH", 1.2, "DESIGN", "bay label engrave depth into the front lip")
CONCEPT_PROPS_X = P("CONCEPT_PROPS_X", -800.0, "ESTIMATE", "PLACEHOLDER x of the desk-prop group, left of the bench, on the floor plane as drawn")
