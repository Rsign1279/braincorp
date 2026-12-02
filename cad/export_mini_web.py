"""Export the original mini cart assembly as separate, named glTF parts in meters."""
from pathlib import Path

import trimesh

import mini

OUT = Path(__file__).parent / "web" / "mini_cart.glb"
TRANSFORM = [[0.001, 0, 0, 0], [0, 0, 0.001, 0], [0, -0.001, 0, 0], [0, 0, 0, 1]]
COLORS = {
    "tub": "#384447",
    "deck": "#c3ceca",
    "platform": "#929ea0",
    "spacer": "#f2b960",
    "tote_T01": "#83c8ab",
    "tote_T02": "#537577",
    "cover": "#647878",
    "handle": "#364345",
    "wheel": "#242a2a",
    "pi": "#3b8157",
    "esp32": "#245e50",
    "hx711": "#bc4b46",
    "jack": "#b1c3c9",
    "bar": "#a1b0b9",
    "led": "#aac9b7",
    "cooler": "#8d9da2",
    "fan": "#313b3c",
}


def add(scene, name, mesh):
    color = next(v for k, v in COLORS.items() if name.startswith(k))
    rgb = [int(color[i:i+2], 16) for i in (1, 3, 5)]
    metal = name.startswith(("bar", "jack", "cooler"))
    mesh.apply_transform(TRANSFORM)
    mesh.visual = trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(
        baseColorFactor=[*rgb, 255],
        metallicFactor=0.45 if metal else 0.0,
        roughnessFactor=0.48 if metal else 0.72,
    ))
    scene.add_geometry(mesh, geom_name=name, node_name=name)


def export():
    scene = trimesh.Scene()
    parts, *_ = mini.assemble()
    for name, mesh in parts.items():
        add(scene, name, mesh)
    for name, (bounds, kind) in mini.proxies().items():
        if kind in ("board", "jack") or name.startswith(("bar_", "led_S")) and kind == "hw":
            add(scene, name, mini.proxy_mesh(name, bounds))
    pi, _ = mini.proxies()["pi_pcb"]
    cx, cy = (pi[0] + pi[1]) / 2, (pi[2] + pi[3]) / 2
    z = pi[5]
    length, width, height = mini.p.COOLER
    add(scene, "cooler_base", mini.box(cx-length/2, cx+length/2, cy-width/2, cy+width/2, z, z+2.5))
    for i in range(13):
        x = cx - length / 2 + 2 + i * 3
        add(scene, f"cooler_fin_{i}", mini.box(x, x+1, cy-width/2, cy+width/2, z+2.5, z+height-3))
    add(scene, "fan", mini.cyl(24, z+height-3, z+height, c=(cx+8, cy, 0)))
    OUT.write_bytes(scene.export(file_type="glb", include_normals=False))
    print(f"{len(scene.geometry)} components, {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    export()
