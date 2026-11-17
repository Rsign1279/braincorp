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
CABLE_OD = P("CABLE_OD", 5.0, "ESTIMATE", "load-cell lead / HX711 bundle outer diameter; MEASURE")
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
