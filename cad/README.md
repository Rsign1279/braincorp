# StockTrace two-slot tote cradle: CAD

Owner: Scout (Startup Architect). This is a parametric model. Every dimension is in **`params.py`**, and each one is tagged:

- **VERIFIED**: read from a cited SparkFun datasheet or product page.
- **ESTIMATE**: guessed from the concept photo. The team must measure it and replace it.
- **DESIGN**: our own choice. Change it freely.

The reference photo is treated as a **concept render** and was used only for rough proportions.

## Filenames: PLACEHOLDER rule
If an STL's size depends on any ESTIMATE value, its filename contains `PLACEHOLDER` and its key size, for example `platform_plate_S1_PLACEHOLDER_394x294x12mm.stl`. Files without `PLACEHOLDER` (the load-cell spacers and the corner lip) depend only on VERIFIED load-cell dimensions and DESIGN choices, so they are final and safe to print now. When the team's measurements go into `params.py`, rebuild. The old PLACEHOLDER files are deleted and new ones are written with the new sizes in their names.

## Regenerate (one command)
```bash
./cad/build.sh
```
On the first run this creates `cad/.venv` and installs `trimesh`, `manifold3d`, `numpy`, `scipy` and `matplotlib`. It costs $0 and needs no account. The script then:
- rewrites every STL in `cad/stl/` (binary STL, units in mm) and `cad/stl/manifest.json`
- redraws the PNGs in `cad/previews/`
- checks that every STL is watertight
- checks that every printable part fits the 220 x 220 x 250 mm bed
- checks that nothing collides: the moving platform vs the base spacer, the deck, the cable clip and the other slot, and the tote vs the corner lips
- checks that the tapered tote clears the corner lips
- checks that the loaded tote stays at or below 80% of the load cell's capacity

It exits with an error if any check fails.

## Layout
- The cart is hand-pushed. Slot **S1** is on the left and **S2** on the right when viewed from the aisle side. Each slot has its own platform plate on its own straight-bar load cell, and its own LED on the deck's front rail.
- An ESP32 and 2 HX711 boards sit in a project box hung under the deck on two straps. The ESP32 connects to the laptop by USB only. There is no Wi-Fi.
- Each slot's load-cell stack, from bottom to top: deck, then the **base spacer** (screwed to the deck and bolted to the cable end of the bar), then the TAL220 bar, then the **platform spacer** (bolted to the force end of the bar and screwed under the plate), then the plywood plate, then 4 corner lips.
- Each spacer touches the bar only over its bolt zone, ending 5 mm past the inner hole, so the strain-gauge section in the middle of the bar is free.
- Each spacer has a 2 mm locating channel so the bar can't rotate.
- Clearances at the current values:
  - bar to deck: **10.0 mm**
  - bar to plate: **10.0 mm**
  - base spacer to plate: **20.7 mm**
  - cable clip to plate: **25.7 mm**
  - S1 to S2 platforms: **40 mm**
- The cable (fixed) end of each bar points toward the cart's centre. Each lead goes through a strain-relief clip and then down a 20 mm hole drilled in the deck to the e-box.

## Load cell: verified figures
The default is **SparkFun SEN-13329, "Load Cell - 10kg, Straight Bar (TAL220)"**. **Important:** SparkFun's **TAL220B (SEN-14729) is the 5 kg version.** It is a shorter 55 mm bar with a single M5 hole at each end. Spacers for it are also generated (`*_TAL220B.stl`). Check the label on the cell you have and use the matching spacers. To make the TAL220B the default, set `LOADCELL_MODEL = "TAL220B"`.

| Parameter | Value | Source |
|---|---|---|
| `TAL220_CAPACITY_KG` | 10 | https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html |
| `TAL220_L` | 80 | https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf (drawing: 80) |
| `TAL220_W` | 12.7 | https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf (drawing: 12.7) |
| `TAL220_H` | 12.7 | https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf (drawing: 12.7) |
| `TAL220_HOLES_FROM_END` | 5x20 | https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf (drawing: 5 + 15 from each end) |
| `TAL220_FORCE_END_THREAD` | M4 | https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf (2xM4 at force-arrow end) / https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html |
| `TAL220_CABLE_END_THREAD` | M5 | https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/TAL220M4M5Update.pdf (2xM5 at cable end) / https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html |
| `TAL220_CABLE_LEN` | 250 | https://www.sparkfun.com/load-cell-10kg-straight-bar-tal220.html (250 mm wire) |
| `TAL220B_CAPACITY_KG` | 5 | https://www.sparkfun.com/load-cell-5kg-straight-bar-tal220b.html (SparkFun sells only 5 kg TAL220B) |
| `TAL220B_L` | 55 | https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf (drawing: 55) |
| `TAL220B_W` | 12.7 | https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf (drawing: 12.7) |
| `TAL220B_H` | 12.7 | https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf (drawing: 12.7) |
| `TAL220B_HOLES_FROM_END` | 7.5 | https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf (40 c-c on 55 bar, symmetric as drawn -> 7.5 derived) |
| `TAL220B_FREE_END_THREAD` | M5 | https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf (2xM5) |
| `TAL220B_CABLE_END_THREAD` | M5 | https://cdn.sparkfun.com/assets/e/5/f/5/6/TAL220B.pdf (2xM5) |
| `TAL220B_CABLE_LEN` | 200 | https://www.sparkfun.com/load-cell-5kg-straight-bar-tal220b.html (200 mm wire) |

## STL files (current build)
| File | Bounding box (mm) | Watertight | Fits 220x220x250 bed | Notes |
|---|---|---|---|---|
| `stl/loadcell_base_spacer.stl` | 25.0 x 50.0 x 12.0 | yes | yes | TAL220 base spacer, cable end, M5 bolts |
| `stl/loadcell_platform_spacer.stl` | 25.0 x 50.0 x 12.0 | yes | yes | TAL220 platform spacer, free end, M4 bolts |
| `stl/loadcell_base_spacer_TAL220B.stl` | 22.0 x 50.0 x 12.0 | yes | yes | TAL220B base spacer, cable end, M5 bolts |
| `stl/loadcell_platform_spacer_TAL220B.stl` | 22.0 x 50.0 x 12.0 | yes | yes | TAL220B platform spacer, free end, M5 bolts |
| `stl/tote_corner_lip.stl` | 45.0 x 45.0 x 20.0 | yes | yes | anti-slide corner lip, 4 per platform |
| `stl/cable_strain_relief_clip_PLACEHOLDER_cable5mm.stl` | 30.0 x 12.0 x 7.0 | yes | yes | cable clip (print-ready, flat top down) |
| `stl/electronics_box_mount_PLACEHOLDER_box200x120x75mm.stl` | 173.0 x 84.0 x 25.0 | yes | yes | hanger strap for project box, 2 per box (print-ready, on its side) |
| `stl/platform_plate_S1_PLACEHOLDER_394x294x12mm.stl` | 394.0 x 294.0 x 12.0 | yes | n/a | CUT FROM 12 mm PLYWOOD, NOT PRINTED (holes = pilot marks) |
| `stl/cradle_assembly_PLACEHOLDER.stl` | 1000.0 x 556.0 x 297.7 | yes | n/a | viewing only: cradle on simplified cart deck |

## Parts list (whole cradle, 2 slots)
| Part | Qty | Make |
|---|---|---|
| `loadcell_base_spacer.stl` | 2 | print |
| `loadcell_platform_spacer.stl` | 2 | print |
| `tote_corner_lip.stl` | 8 (4 per platform) | print |
| `cable_strain_relief_clip_PLACEHOLDER_*.stl` | 2 (add more along the cable run if needed) | print |
| `electronics_box_mount_PLACEHOLDER_*.stl` | 2 (straps for one box) | print |
| `platform_plate_S1_PLACEHOLDER_*.stl` (same plate for S2) | 2 | **cut from 12 mm plywood, not printed**. Its holes are 2.5 mm pilot marks. |
| SparkFun TAL220 10 kg load cell (SEN-13329) | 2 | buy or borrow |
| HX711 amplifier board | 2 | buy or borrow |
| ESP32 dev board, USB cable to the laptop | 1 | buy or borrow |
| Project box, about 200 x 120 x 75 mm (ESTIMATE) | 1 | buy or borrow |
| Slot LED with bezel (about 12 mm) | 2 | buy or borrow |
| `cradle_assembly_PLACEHOLDER.stl` | n/a | for viewing only, don't print |

## Hardware (bolts sized to the VERIFIED load-cell threads)
| Item | Qty (2 slots) | Where |
|---|---|---|
| M5 x 10 socket head cap screw (ISO 4762) | 4 | base spacer to the cable end of the TAL220 (threaded M5). Head sits in a 9.5 x 5.5 mm counterbore. About 5.5 mm of thread engages, and the bolt doesn't come out the top of the bar. |
| M4 x 10 socket head cap screw (ISO 4762) | 4 | platform spacer to the force end of the TAL220 (threaded M4). Head sits in an 8 x 4.5 mm counterbore. |
| 4 x 20 mm countersunk wood screw (#8 x 3/4") | 16 | 4 per spacer: base spacers into the deck, platform spacers into the plate underside. They pass through about 10 mm of spacer and bite about 10 mm into wood, so they won't come through the 12 mm ply. |
| 3.5 x 16 mm pan-head wood screw (#6 x 5/8") | 16 | 2 per corner lip. The head sits in a 7 mm counterbore on a 6 mm seat, so about 10 mm goes into the plate. |
| 3.5 x 12 mm countersunk wood screw (#6 x 1/2") | 4 | 2 per cable clip, into the deck |
| 4 x 16 mm pan or countersunk wood screw | 4 | 1 per strap flange into the deck underside (check the deck thickness first) |
| For the TAL220B variant only | | 2 x M5 x 10 per slot, one through each spacer |

Bolt length is the length that suits the default 12 mm spacer. If you change `SPACER_BODY_H` or the counterbore depths, recheck the bolt lengths.

## Print settings (suggested)
- PETG (better, less creep under steady load) or PLA. Use a 0.4 mm nozzle and 0.2 mm layers.
- **Spacers:** 4 walls, 40% infill (gyroid or grid), 5 top and bottom layers. Print flat with the channel facing up. No supports needed.
- **Corner lips, clips and straps:** 3 to 4 walls, 40% infill. The clip STL is already oriented with its flat top on the bed. Print the strap on its side as exported, so the layers run along the strap and it is strong in bending.
- Check that an M4 and an M5 bolt pass through the printed holes. If they're tight, drill out to 4.5 and 5.5 mm.

## ESTIMATE values the team must measure (then run `./cad/build.sh`)
| Parameter | Current guess | What to measure |
|---|---|---|
| `DECK_L` | 1000 | cart top deck length (photo); MEASURE |
| `DECK_W` | 550 | cart top deck width/depth (photo); MEASURE |
| `DECK_T` | 19 | cart top deck thickness, looks like plywood (photo); MEASURE |
| `DECK_LIP_H` | 0 | raised lip around deck edge, none visible in photo; MEASURE |
| `ATTACH_METHOD` | wood screws into deck | how the cradle fixes to the cart (screws/clamps/straps/bolts); CONFIRM |
| `TOTE_RIM_L` | 400 | tote outside length at top rim (photo); MEASURE |
| `TOTE_RIM_W` | 300 | tote outside width at top rim (photo); MEASURE |
| `TOTE_BASE_L` | 360 | tote outside length at base (photo); MEASURE |
| `TOTE_BASE_W` | 260 | tote outside width at base (photo); MEASURE |
| `TOTE_H` | 150 | tote height (photo); MEASURE |
| `TOTE_MASS_EMPTY_G` | 1000 | empty tote mass; WEIGH |
| `TOTE_MASS_LOADED_G` | 3000 | tote + demo product mass; WEIGH (must stay < cell capacity, see README) |
| `TOTE_WALL` | 3 | tote wall thickness, assembly view only |
| `CABLE_OD` | 5 | load-cell lead / HX711 bundle outer diameter; MEASURE |
| `EBOX_L` | 200 | project box length (photo); MEASURE |
| `EBOX_W` | 120 | project box width (photo); MEASURE |
| `EBOX_H` | 75 | project box height (photo); MEASURE |
| `LED_D` | 12 | slot LED bezel diameter on deck front rail (photo) |

Also check that the loaded tote stays under 8 kg (80% of the 10 kg cell). The build refuses to run if `TOTE_MASS_LOADED_G` is over that.

## Known limits and notes
- Each platform rests on a single straight-bar cell. The TAL220 is a parallel-beam cell, so it tolerates some off-centre load, but the corner lips keep the tote centred for repeatable readings. Calibrate with the tote sitting in the lips.
- There are no hard overload stops in v0.1. The plate sits 10 mm above the bar and about 33 mm above the deck. Don't lean on the platforms.
- The powered cart is a **concept only** and is not modelled here. It goes in the slides, per the spec.
