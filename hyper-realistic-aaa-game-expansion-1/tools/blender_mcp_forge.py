"""
Unified Blender MCP Asset Forge — Araya: Tideborn (Sovereign Isles)
------------------------------------------------------------------
Combines the offline Blender MCP export pipelines from both `araya` and
`tideborn` so artists/developers can further refine or re-export the
bundled GLB models in `public/models/` using headless Blender 4.2/4.3
and `blender-mcp`.

Note: Blender is NOT required at runtime. All exported GLB models from
both Araya and Tideborn are already shipped in `public/models/araya/`
and `public/models/tideborn/` and upgraded at runtime in `src/game/assets.ts`
with PBR `MeshStandardMaterial`, bump maps, PMREM environment reflections,
and golden-hour Fresnel rim shading.

Usage (in an isolated Python 3.11 environment):
    pip install bpy==4.3.0 blender-mcp==1.9.1 numpy==1.26.4 pillow
    python tools/blender_mcp_forge.py --polish-all
"""

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT / "public" / "models"


def polish_glb_with_bpy(glb_path: Path, decimate_lod: float | None = None) -> None:
    import bpy  # type: ignore

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))

    for obj in list(bpy.data.objects):
        if obj.type != "MESH":
            continue
        bpy.context.view_layer.objects.active = obj
        # Weighted smooth normals for cleaner specular shading in WebGL2
        bpy.ops.object.shade_smooth()
        if decimate_lod is not None and 0.1 < decimate_lod < 1.0:
            mod = obj.modifiers.new(name="LOD_Decimate", type="DECIMATE")
            mod.ratio = decimate_lod
            bpy.ops.object.modifier_apply(modifier=mod.name)

    out_path = (
        glb_path.with_stem(f"{glb_path.stem}-lod")
        if decimate_lod is not None
        else glb_path
    )
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_apply=True,
        export_normals=True,
        export_texcoords=True,
        export_yup=True,
    )
    print(f"[forge] exported {out_path.relative_to(ROOT)}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Unified Blender MCP GLB Forge")
    parser.add_argument("--polish-all", action="store_true", help="Re-smooth normals on all GLBs")
    parser.add_argument("--make-lods", action="store_true", help="Generate 0.45-ratio LOD variants")
    args = parser.parse_args()

    try:
        import bpy  # noqa: F401
    except ImportError:
        print(
            "bpy is not installed in this environment. Install bpy==4.3.0 and blender-mcp "
            "in an isolated Python 3.11 venv to run offline Blender MCP passes.",
            file=sys.stderr,
        )
        return 1

    glbs = sorted(MODELS_DIR.rglob("*.glb"))
    for p in glbs:
        if "-lod" in p.stem:
            continue
        if args.polish_all:
            polish_glb_with_bpy(p)
        if args.make_lods:
            polish_glb_with_bpy(p, decimate_lod=0.45)

    return 0


if __name__ == "__main__":
    os.chdir(ROOT)
    raise SystemExit(main())
