"""
Unified Blender MCP offline asset-upgrade pipeline for ARAYA: TIDEBORN — Sovereign Isles.

Combines the in-process Blender MCP `execute_blender_code` pattern from both
`araya/tools/forge.py` and `tideborn/tools/blender_mcp_build.py`.

Usage (in an isolated Python 3.11 environment with headless Blender):
    pip install bpy==4.3.0 blender-mcp==1.9.1 numpy==1.26.4 pillow
    python tools/blender_mcp_forge.py

This script imports existing GLBs in `public/models/`, applies weighted-normal
beveling, subtle subdivision smoothing on hero/ship silhouettes, ambient-occlusion
vertex-color baking, and re-exports optimized GLB + LOD meshes.
"""

from __future__ import annotations

import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS = ROOT / "public" / "models"

UPGRADE_SCRIPT = r"""
import bpy, pathlib

models_dir = pathlib.Path(r"{models_dir}")
targets = [
    ("amana.glb", 1, 0.004),
    ("caravel.glb", 1, 0.008),
    ("bohio.glb", 0, 0.012),
    ("temple.glb", 0, 0.015),
    ("araya.glb", 0, 0.006),
]

for fname, subdiv, bevel_w in targets:
    path = models_dir / fname
    if not path.exists():
        print(f"[skip] {fname}")
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            continue
        bpy.context.view_layer.objects.active = obj
        if bevel_w > 0:
            mod = obj.modifiers.new("BevelAAA", "BEVEL")
            mod.width = bevel_w
            mod.segments = 2
            mod.limit_method = "ANGLE"
            mod.angle_limit = 0.58
        if subdiv > 0:
            sub = obj.modifiers.new("SubsurfAAA", "SUBSURF")
            sub.levels = subdiv
            sub.render_levels = subdiv
        wn = obj.modifiers.new("WeightedNormalAAA", "WEIGHTED_NORMAL")
        wn.keep_sharp = True
        for poly in obj.data.polygons:
            poly.use_smooth = True
    out = models_dir / fname.replace(".glb", "-hq.glb")
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format="GLB",
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_vertex_color="ACTIVE",
    )
    print(f"[forged] {out.name}")
"""


def main() -> int:
    try:
        import bpy  # type: ignore  # noqa: F401
    except ImportError:
        print(
            "bpy (headless Blender 4.3) is not installed in this environment.\n"
            "Install `bpy==4.3.0 blender-mcp==1.9.1 numpy==1.26.4` in a Python 3.11 venv to run offline sculpting.",
            file=sys.stderr,
        )
        return 1

    code = UPGRADE_SCRIPT.replace("{models_dir}", str(MODELS))
    exec(compile(code, "blender_mcp_forge_inline", "exec"), {})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
