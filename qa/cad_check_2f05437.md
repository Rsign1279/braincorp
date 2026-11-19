# CAD check: cradle STLs at `2f05437`

**Author:** Sentinel (QA)
**Date:** Tuesday, Nov 17, 2026 (America/Chicago)
**Commit checked:** `2f05437` (`2f0543759071ce8d3c539626a2aa7645f13f4951`), 2026-11-17 13:12:18 America/Chicago
**Trees:** `/workspace/stocktrace/cad/stl/` at that commit (HEAD `08a02f7` does not change `cad/`)
**Method:** trimesh 5.2.1 + numpy, read-only on the committed `.stl` files. `cad/` was not modified or committed. Watertight, winding, volume, and degeneracy were evaluated after merging coincident STL vertices (raw STLs are triangle soups; that is normal). Degenerate face = area ≤ 1e-12 mm². Bed fit tries the three axis-aligned orientations against a 220 × 220 mm bed. Units are judged from extents (plausible mm if every side is in 1–5000 mm).

## Verdict

**PASS**

All 9 committed STLs are closed solids in millimetres, with consistent winding, no degenerate faces, and positive volume. Printable parts fit a 220 × 220 mm bed in every axis-aligned orientation. The plate, lip, spacer-variant, and `./cad/build.sh` claims all hold. A temp-copy rebuild was byte-identical to the committed STLs.

## Per-file results

Checks below are after vertex merge. “PLACEHOLDER” is from the filename. Bed fit is “any of 3 axis-aligned orientations.” Volume is the mesh volume, not a solid bounding box.

| File | Tris | Watertight | Winding consistent | Degenerate faces | Volume > 0 | Volume (cm³) | Bbox (mm) | Units mm? | Fits 220×220 bed | PLACEHOLDER |
| --- | ---: | --- | --- | ---: | --- | ---: | --- | --- | --- | --- |
| `loadcell_base_spacer.stl` | 3064 | yes | yes | 0 | yes | 12.5267 | 25.00 × 50.00 × 12.00 | yes | yes (all 3) | no |
| `loadcell_platform_spacer.stl` | 3060 | yes | yes | 0 | yes | 12.8923 | 25.00 × 50.00 × 12.00 | yes | yes (all 3) | no |
| `loadcell_base_spacer_TAL220B.stl` | 2544 | yes | yes | 0 | yes | 11.3013 | 22.00 × 50.00 × 12.00 | yes | yes (all 3) | no |
| `loadcell_platform_spacer_TAL220B.stl` | 2544 | yes | yes | 0 | yes | 11.3013 | 22.00 × 50.00 × 12.00 | yes | yes (all 3) | no |
| `tote_corner_lip.stl` | 1098 | yes | yes | 0 | yes | 11.2831 | 45.00 × 45.00 × 20.00 | yes | yes (all 3) | no |
| `cable_strain_relief_clip_PLACEHOLDER_cable5mm.stl` | 1168 | yes | yes | 0 | yes | 1.2188 | 30.00 × 12.00 × 7.00 | yes | yes (all 3) | yes |
| `electronics_box_mount_PLACEHOLDER_box200x120x75mm.stl` | 606 | yes | yes | 0 | yes | 23.4893 | 173.00 × 84.00 × 25.00 | yes | yes (all 3) | yes |
| `platform_plate_S1_PLACEHOLDER_394x294x12mm.stl` | 3132 | yes | yes | 0 | yes | 1389.3263 | 394.00 × 294.00 × 12.00 | yes | no (all 3 fail; not a printed part) | yes |
| `cradle_assembly_PLACEHOLDER.stl` | 31844 | yes | yes | 0 | yes | 17053.5351 | 1000.00 × 555.99 × 297.70 | yes | no (all 3 fail; viewing only) | yes |

Extents are in a plausible millimetre range for these parts (7 mm clip height up to a 1000 mm assembly). They are not metres or inches.

### Bed orientations (printable parts all pass; cut/view parts fail as expected)

| File | Z-up (XY) | Y-up (XZ) | X-up (YZ) |
| --- | --- | --- | --- |
| `loadcell_base_spacer.stl` | 25 × 50 — fit | 25 × 12 — fit | 50 × 12 — fit |
| `loadcell_platform_spacer.stl` | 25 × 50 — fit | 25 × 12 — fit | 50 × 12 — fit |
| `loadcell_base_spacer_TAL220B.stl` | 22 × 50 — fit | 22 × 12 — fit | 50 × 12 — fit |
| `loadcell_platform_spacer_TAL220B.stl` | 22 × 50 — fit | 22 × 12 — fit | 50 × 12 — fit |
| `tote_corner_lip.stl` | 45 × 45 — fit | 45 × 20 — fit | 45 × 20 — fit |
| `cable_strain_relief_clip_PLACEHOLDER_cable5mm.stl` | 30 × 12 — fit | 30 × 7 — fit | 12 × 7 — fit |
| `electronics_box_mount_PLACEHOLDER_box200x120x75mm.stl` | 173 × 84 — fit | 173 × 25 — fit | 84 × 25 — fit |
| `platform_plate_S1_PLACEHOLDER_394x294x12mm.stl` | 394 × 294 — no | 394 × 12 — no | 294 × 12 — no |
| `cradle_assembly_PLACEHOLDER.stl` | 1000 × 555.99 — no | 1000 × 297.70 — no | 555.99 × 297.70 — no |

## Claim checks

| Claim | Result | Evidence |
| --- | --- | --- |
| The plate is 394 × 294 × 12 mm | **PASS** | `platform_plate_S1_PLACEHOLDER_394x294x12mm.stl` bbox is exactly 394 × 294 × 12 mm (X −197..197, Y −147..147, Z 0..12). Mesh volume is 1,389,326.28 mm³, which is 705.72 mm³ less than a solid 394×294×12 box (1,390,032 mm³) because of holes. |
| The 20 mm corner lips measure 20 mm | **PASS** | `tote_corner_lip.stl` bbox is 45 × 45 × 20 mm, with height along Z from 0 to 20.000 mm. That matches `LIP_H = 20` and `LIP_LEG = 45` in `params.py`. |
| Both TAL220 and `*_TAL220B` spacer variants exist | **PASS** | Default TAL220: `loadcell_base_spacer.stl`, `loadcell_platform_spacer.stl` (25 × 50 × 12 mm). TAL220B: `loadcell_base_spacer_TAL220B.stl`, `loadcell_platform_spacer_TAL220B.stl` (22 × 50 × 12 mm). |
| `./cad/build.sh` exists and, if it runs offline in a temp copy, regenerated STLs match committed bbox and volume | **PASS** | Script exists at `cad/build.sh`. Copied `cad/` (with `.venv`) to `/tmp/cad_rebuild` and ran `./build.sh` offline (`MPLBACKEND=Agg`). Exit 0, printed `OK`, interference volumes all 0.0. All 9 regenerated STLs were **byte-identical** to the committed files (bbox Δ = 0, volume Δ = 0). Nothing was written into the repo. |

## Notes (not failures)

1. **Raw STLs are triangle soups.** Before merging coincident vertices, each file has `vertices = 3 × triangles` and looks non-watertight. After the merge, every file is watertight, winding-consistent, `is_volume=True`, with 0 boundary edges and 0 non-manifold edges. This is the standard way to check an STL, and it matches Scout’s “watertight” claim and `manifest.json`.
2. **The two TAL220B spacer files are byte-identical** (same SHA-256, same 2,544 triangles, same 11.3013 cm³). That is expected: `params.py` gives TAL220B the same M5 thread and single-hole pattern on both ends, and `build.py` builds each spacer from that cell + thread.
3. **`electronics_box_mount_PLACEHOLDER_box200x120x75mm.stl` contains two bodies** (two hanger straps, “2 per box”). Each is watertight, 38 × 84 × 25 mm, volume 11,744.67 mm³, mirrored about X (x = −86.5..−48.5 and x = 48.5..86.5). The combined bbox is 173 × 84 × 25 mm, which still fits the bed in every axis-aligned orientation.
4. **`manifest.json` volumes are rounded to 2 decimals** and agree with the mesh volumes (for example 12.53 vs 12.5267 cm³). Face counts match exactly. The assembly Y extent is 555.98999 mm; the manifest lists 555.99, and `build.sh` prints 556.0.
5. **`cradle_assembly_PLACEHOLDER.stl` is 9 bodies** (assembly of several parts). Still a closed, positive-volume solid overall. Y/Z extents show typical float32 STL rounding (555.98999 × 297.699997 mm).

## Rebuild comparison (temp copy only)

| File | Byte-identical | Bbox Δ (mm) | Volume Δ (mm³) |
| --- | --- | --- | --- |
| all 9 `.stl` files | yes | 0 | 0 |

This file is a QA record only. It is not committed.
