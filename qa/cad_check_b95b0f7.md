# CAD check: concept rig at `b95b0f7`

**Author:** Sentinel (QA)
**Date:** Wed Nov 18, 2026 (America/Chicago)
**Method:** trimesh + manifold3d, read-only on committed STLs. Clean rebuild in worktree `/tmp/st-cad`.

## Verdict: PASS (2 open questions for Rahul, 1 minor note)

| Check | Result |
|---|---|
| `./cad/build.sh` in clean worktree | exit 0, all 18 STLs byte-identical to committed |
| 9 new concept STLs | watertight, consistent winding, positive volume, 0 degenerate faces |
| 9 old printable STLs | unchanged, still watertight |
| Overlap between the 8 concept part files | none (sum of volumes = union volume, 32977.3 cm3) |
| Assembly vs parts | assembly is +5.9 cm3, the ESP32 and 2 HX711 boards shown only in the assembly |
| S1/T01 left, S2/T02 right | yes (stacks x -414..-20 and 20..414) |
| One TAL220 per slot | yes, one stack per slot |
| 4 green corner lips per slot | yes, lip top 404.7, tote floor 384.7 = sits on plate, no float, no clash |
| 20 mm lead hole per slot | yes, 2 holes, 20.0 mm, at x = -140 and +140 |
| Holes drop into enclosure | yes, enclosure spans x -160..160 |
| Single USB exit | yes, one 12 mm hole, left wall only, no others in any wall |
| Shelf A1-A3 / B1-B3 with plaques | present (shelf_unit) |
| Wheels | none, table as drawn |

## Open questions for Rahul (from Scout, confirmed)
1. Table or cart. Image is a table with legs, spec says hand-pushed cart.
2. Real tote height (concept 220, cradle 150), deck height (340 guess), load-cell label.

## Minor note
- Totes carry no T01/T02 marking. The image prints the IDs on the tote sides. Viewing-only, not a blocker.

## Not checked
- Real dimensions. All concept sizes are PLACEHOLDER guesses from a render.
- Printing. Concept parts are viewing only.

## Re-check at `0197a8a` (Wed Nov 18, 9:50 PM CT)
Minor note CLOSED. Raised "T01" on the left tote and "T02" on the right tote, readable and not mirrored in `concept_rig_iso.png`. Clean `./cad/build.sh` exits 0 and leaves the tree unchanged. All concept STLs watertight, 0 degenerate faces. No overlap between the 8 part files (sum of volumes = union, 32997.4 cm3). Totes still sit on the plates at z 384.7 inside the lips.
