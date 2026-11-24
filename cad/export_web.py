"""Web exports of the concept rig for the app's 3D hero (viewing only, PLACEHOLDER sizes).
Run: cad/.venv/bin/python cad/export_web.py
Writes cad/web/concept_rig.glb (mesh, metres, Y up) and
cad/web/concept_rig_points.bin (N x 3 float32, centred, scaled to fit a unit sphere)
plus cad/web/concept_rig_points.json (metadata). No logos, no brand marks."""
import json, pathlib
import numpy as np, trimesh
here = pathlib.Path(__file__).parent
out = here / "web"; out.mkdir(exist_ok=True)
m = trimesh.load(here / "stl" / "concept_rig_assembly_PLACEHOLDER.stl")
assert m.is_watertight
# mm, Z up  ->  metres, Y up (glTF convention)
g = m.copy(); g.apply_scale(0.001)
g.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))
g.apply_translation(-g.bounds.mean(axis=0))
g.export(out / "concept_rig.glb")
N = 12000
pts, _ = trimesh.sample.sample_surface_even(g, N, seed=7) if "seed" in trimesh.sample.sample_surface_even.__code__.co_varnames else trimesh.sample.sample_surface_even(g, N)
pts = np.asarray(pts, dtype=np.float32)
r = float(np.linalg.norm(pts, axis=1).max())
pts /= r
pts.astype("<f4").tofile(out / "concept_rig_points.bin")
json.dump({"source": "stl/concept_rig_assembly_PLACEHOLDER.stl", "points": int(len(pts)),
           "format": "little-endian float32 x,y,z interleaved", "units": "unit sphere (divide-by %.4f m)" % r,
           "up": "+Y", "front": "-Z (aisle side)", "status": "CAD concept, PLACEHOLDER sizes, viewing only"},
          open(out / "concept_rig_points.json", "w"), indent=2)
print("glb faces", len(g.faces), "points", len(pts), "radius_m", round(r, 3))
