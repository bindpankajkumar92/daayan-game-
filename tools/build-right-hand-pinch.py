"""
Build public/assets/models/right-hand-hold.glb from glb files/hand_pinch_pose_textured.glb.

Run:
  "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --python tools/build-right-hand-pinch.py

What it does:
  1. Imports glb files/hand_pinch_pose_textured.glb (anatomical RIGHT hand in pinch pose: thumb on
     +Z front, fingers behind on -Z, palm facing -X toward the note/book, forearm exiting +X/-Y).
  2. Deletes the 15 disconnected floating AI-generation scraps inside the finger gap, keeping only
     the main hand component.
  3. Welds coincident verts, fills small holes left by removed scraps (keeps geometry manifold where
     possible), recalculates outward normals, and smoothly extends the forearm down-right so the flat
     wrist cut stays off-screen on both desktop and mobile landscape viewports.
  4. Translates the pinch-grip center to local origin (0, 0, 0) so PhysicalInspectOverlay.placeRightHandOn
     seats the paper/book right edge directly between the thumb pad (+Z) and curled fingers (-Z).
  5. Generates clean box-projected UVs and a subtle seamless skin texture matching the main left hand
     (HeldLantern.ts: #d69c80 warm tan), exports a clean GLB with RightHandSkin material.
"""

import os
import math
import random
import bpy
import bmesh
from mathutils import Vector

SRC = r"D:\daayan game with optimsation\daayan - main\glb files\hand_pinch_pose_textured.glb"
OUT_RAW = r"C:\Users\TIMOTHY\.gemini\antigravity\brain\74fdf68d-d994-4608-9805-cadb4b540971\scratch\right-hand-pinch-raw.glb"
TEX_PATH = r"C:\Users\TIMOTHY\.gemini\antigravity\brain\74fdf68d-d994-4608-9805-cadb4b540971\scratch\hand_skin_match.jpg"
PREVIEW_DIR = r"C:\Users\TIMOTHY\.gemini\antigravity\brain\74fdf68d-d994-4608-9805-cadb4b540971\scratch"

# Measured pinch-grip anchor in raw glTF coords (thumb inner ~ z=+0.16..+0.24, curled fingers ~ z=-0.04..+0.036).
# Origin placed slightly inside the thumb-side of the channel, right where the note edge meets the pads.
PINCH_ORIGIN_GLTF = Vector((-0.095, 0.785, 0.140))

# Axis helper: glTF (x, y, z) <-> Blender (x, -z, y)
def gltf_to_bl(v: Vector) -> Vector:
    return Vector((v.x, -v.z, v.y))

def bl_to_gltf(v: Vector) -> Vector:
    return Vector((v.x, v.z, -v.y))

def make_skin_texture(path: str, size: int = 512) -> None:
    """Create a subtle seamless warm-tan skin texture matching HeldLantern's #d69c80 skin tone."""
    img = bpy.data.images.new("HandSkinMatch", width=size, height=size, alpha=False)
    rng = random.Random(42)
    # Match HeldLantern.ts HAND_SKIN_COLOR = 0xd69c80 -> sRGB (0.839, 0.612, 0.502).
    # Keep variation very subtle (±3%) so the texture blends naturally with the smooth photogrammetry left fist.
    base_r, base_g, base_b = 0.839, 0.612, 0.502
    # Low-frequency mottling grid (16x16 bilinearly sampled) + tiny pore noise
    g_n = 16
    grid = [[(rng.random() - 0.5) for _ in range(g_n)] for _ in range(g_n)]

    def sample_grid(u: float, v: float) -> float:
        fx = u * g_n
        fy = v * g_n
        ix0 = int(fx) % g_n
        iy0 = int(fy) % g_n
        ix1 = (ix0 + 1) % g_n
        iy1 = (iy0 + 1) % g_n
        tx = fx - math.floor(fx)
        ty = fy - math.floor(fy)
        tx = tx * tx * (3.0 - 2.0 * tx)
        ty = ty * ty * (3.0 - 2.0 * ty)
        a = grid[iy0][ix0] * (1.0 - tx) + grid[iy0][ix1] * tx
        b = grid[iy1][ix0] * (1.0 - tx) + grid[iy1][ix1] * tx
        return a * (1.0 - ty) + b * ty

    pixels = [1.0] * (size * size * 4)
    for y in range(size):
        vv = y / size
        for x in range(size):
            uu = x / size
            m = sample_grid(uu, vv) * 0.055
            m2 = sample_grid(uu * 3.0, vv * 3.0) * 0.022
            pore = (rng.random() - 0.5) * 0.024
            d = m + m2 + pore
            idx = (y * size + x) * 4
            pixels[idx] = max(0.0, min(1.0, base_r + d * 0.95))
            pixels[idx + 1] = max(0.0, min(1.0, base_g + d * 0.85))
            pixels[idx + 2] = max(0.0, min(1.0, base_b + d * 0.78))
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.filepath_raw = path
    img.file_format = 'JPEG'
    bpy.context.scene.render.image_settings.quality = 92
    img.save_render(path) if False else img.save()
    bpy.data.images.remove(img)

def clean_and_extend():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)

    obj = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    # 1. Keep only the largest connected component (removes the 15 floating AI scraps in the pinch gap)
    visited = set()
    best_comp = set()
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        visited.add(v.index)
        comp = set()
        while stack:
            cur = stack.pop()
            comp.add(cur)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov.index not in visited:
                    visited.add(ov.index)
                    stack.append(ov)
        if len(comp) > len(best_comp):
            best_comp = comp

    del_verts = [v for v in bm.verts if v not in best_comp]
    bmesh.ops.delete(bm, geom=del_verts, context='VERTS')
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)

    # 2. Fill small pinhole gaps left by the removed scraps (never touches the large 124-vert wrist cap loop)
    b_edges = [e for e in bm.edges if e.is_boundary]
    if b_edges:
        bmesh.ops.holes_fill(bm, edges=b_edges, sides=40)

    # 3. Measure wrist cap center, open the closed flat wrist cap, and extend forearm smoothly
    #    downward-right along its natural tangent so the cut stump never shows on screen.
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    wrist_pts_g = [bl_to_gltf(v.co) for v in bm.verts if bl_to_gltf(v.co).y < 0.045]
    wrist_mid_g = [bl_to_gltf(v.co) for v in bm.verts if 0.14 <= bl_to_gltf(v.co).y <= 0.24]
    c_bot = sum(wrist_pts_g, Vector()) / len(wrist_pts_g)
    c_mid = sum(wrist_mid_g, Vector()) / len(wrist_mid_g)
    arm_dir_g = (c_bot - c_mid).normalized()
    print(f"Wrist c_bot={tuple(round(x,4) for x in c_bot)} c_mid={tuple(round(x,4) for x in c_mid)} arm_dir_g={tuple(round(x,4) for x in arm_dir_g)}")

    # Delete flat downward-facing wrist cap faces so we expose the clean open wrist ring.
    cap_faces = [
        f for f in bm.faces
        if all(bl_to_gltf(v.co).y < 0.05 for v in f.verts) and bl_to_gltf(f.normal).y < -0.55
    ]
    print(f"Removing {len(cap_faces)} flat wrist cap faces")
    if cap_faces:
        bmesh.ops.delete(bm, geom=cap_faces, context='FACES')

    bm.edges.ensure_lookup_table()
    wrist_b_edges = [e for e in bm.edges if e.is_boundary and all(bl_to_gltf(v.co).y < 0.06 for v in e.verts)]
    print(f"Wrist boundary edges: {len(wrist_b_edges)}")

    if wrist_b_edges:
        arm_dir_bl = gltf_to_bl(arm_dir_g).normalized()
        # Use boundary loop centroid as extrusion anchor
        bv_set = set()
        for e in wrist_b_edges:
            bv_set.add(e.verts[0])
            bv_set.add(e.verts[1])
        seam_verts = list(bv_set)
        prev_center = sum((v.co for v in bv_set), Vector()) / len(bv_set)
        ext_len = 1.05
        rings = 8
        cur_edges = wrist_b_edges
        for r in range(1, rings + 1):
            res = bmesh.ops.extrude_edge_only(bm, edges=cur_edges)
            new_verts = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
            new_edges = [g for g in res['geom'] if isinstance(g, bmesh.types.BMEdge)]
            step = ext_len / rings
            ring_scale = 1.028  # gentle forearm widening toward elbow
            ring_center = prev_center + arm_dir_bl * step
            for v in new_verts:
                rel = v.co - prev_center
                along = rel.dot(arm_dir_bl)
                radial = rel - arm_dir_bl * along
                v.co = ring_center + radial * ring_scale + arm_dir_bl * along
            prev_center = ring_center
            nv_set = set(new_verts)
            cur_edges = [e for e in new_edges if e.verts[0] in nv_set and e.verts[1] in nv_set]

        if cur_edges:
            bmesh.ops.holes_fill(bm, edges=cur_edges, sides=len(cur_edges) + 4)

        # Gently relax the original-wrist-to-extension seam so lighting runs smoothly down the arm.
        bmesh.ops.smooth_vert(bm, verts=seam_verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bmesh.ops.smooth_vert(bm, verts=seam_verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)

    # 4. Recalculate outward normals
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # 5. Shift pinch-grip origin to (0, 0, 0)
    origin_bl = gltf_to_bl(PINCH_ORIGIN_GLTF)
    for v in bm.verts:
        v.co -= origin_bl

    # 6. Apply clean mesh and smooth shading
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    bpy.ops.object.shade_smooth()

    # 7. Generate subtle seamless skin texture & Smart UV project so the GLB has real UVs + texture
    make_skin_texture(TEX_PATH, 256)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')

    mat = bpy.data.materials.new("RightHandSkin")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0.0
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = bpy.data.images.load(TEX_PATH)
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    obj.name = "RightHand"
    obj.data.name = "RightHand"

    # Stats
    pts_g = [bl_to_gltf(v.co) for v in obj.data.vertices]
    print(f"Final hand verts={len(obj.data.vertices)} polys={len(obj.data.polygons)} uvs={len(obj.data.uv_layers)}")
    print(f"glTF bbox X[{min(p.x for p in pts_g):.3f},{max(p.x for p in pts_g):.3f}] Y[{min(p.y for p in pts_g):.3f},{max(p.y for p in pts_g):.3f}] Z[{min(p.z for p in pts_g):.3f},{max(p.z for p in pts_g):.3f}]")

    # Export raw GLB
    bpy.ops.export_scene.gltf(
        filepath=OUT_RAW,
        export_format='GLB',
        use_selection=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
    )
    print("Exported:", OUT_RAW, os.path.getsize(OUT_RAW), "bytes")

    # Render preview WITH a dummy translucent paper card seated at local x<=0, z=0 so we see exact thumb/finger grip
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=gltf_to_bl(Vector((-0.30, 0.0, 0.0))))
    card = bpy.context.active_object
    card.scale = (0.60, 0.02, 0.72)  # Blender X=width, Y=thickness (glTF Z), Z=height (glTF Y)
    card_mat = bpy.data.materials.new("Card")
    card_mat.use_nodes = True
    card_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.92, 0.85, 0.65, 1.0)
    card.data.materials.append(card_mat)

    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.resolution_x = 512
    scene.render.resolution_y = 512
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'TEXTURE'

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 50
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    center = gltf_to_bl(Vector((-0.05, -0.15, 0.0)))
    for name, d_g in [
        ("grip_front", Vector((0.0, 0.05, 1.0)).normalized()),
        ("grip_angle", Vector((-0.45, 0.25, 0.85)).normalized()),
        ("grip_top", Vector((0.0, 1.0, 0.08)).normalized()),
    ]:
        cam.location = center + gltf_to_bl(d_g) * 2.2
        cam.rotation_euler = (center - cam.location).normalized().to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(PREVIEW_DIR, f"pinch_{name}.png")
        bpy.ops.render.render(write_still=True)

clean_and_extend()
