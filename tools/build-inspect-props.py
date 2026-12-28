"""
Build inspect-props.glb — the close-up physical reading props for PhysicalInspectOverlay.

Run with Blender 5.x:
  blender -b --python tools/build-inspect-props.py

All geometry below is authored in glTF / Three.js coordinates:
  +X right, +Y up, +Z toward the viewer (pages face +Z).
Helper B() converts (gx, gy, gz) -> Blender (gx, -gz, gy), which Blender's glTF exporter
(exports +Y up) maps back to exactly (gx, gy, gz). UVs are written as (u, 1 - v_three)
because the exporter flips V, so the exported Three.js UV.y equals v_three and a default
CanvasTexture (flipY = true) draws canvas y=0 at v_three = 1 (the top of the page).

Node layout (referenced by name from src/ui/PhysicalInspectOverlay.ts):
  DiarySet
    Spine
    LeftHalf            (rotates about Y at x=0 from +0.95 rad to 0 for the open-in beat)
      LeftCover, LeftBrass, PageBlockLeft, PageLeft
    RightHalf
      RightCover, RightBrass, PageBlockRight, PageRight
    Bookmark
  PaperSet
    PaperNote           (crumpled note-father geometry, planar front UVs; mat 0 front, mat 1 back)
  StickySet
    StickyPad, StickyNote
  FountainPen           (origin at nib tip, barrel along +Y)
  BallpointPen          (origin at ball tip, barrel along +Y)
  Inkwell               (origin at base centre)
"""

import bpy
import math
import os
from mathutils import Vector, Matrix

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC_NOTE = os.path.join(ROOT, "public", "assets", "models", "note-father.glb")
OUT_GLB = os.path.join(ROOT, "public", "assets", "models", "inspect-props.glb")

# Shared page constants — mirrored in PhysicalInspectOverlay.ts (PAGE_W, PAGE_H, SPINE_GAP, pageTopZ).
PAGE_W = 0.155
PAGE_H = 0.222
SPINE_GAP = 0.0022
COVER_W = 0.166
COVER_H = 0.238
DESK_Z = -0.0065
BLOCK_BOTTOM = 0.0


def page_top_z(d):
    """Height of the open page above BLOCK_BOTTOM at distance d from the spine."""
    t = max(0.0, min(1.0, d / PAGE_W))
    return 0.0176 + 0.0034 * (1.0 - math.exp(-t * 7.0)) - 0.0012 * t * t


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def B(v):
    return (v[0], -v[2], v[1])


def make_mat(name, color, roughness=0.5, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    m.diffuse_color = (color[0], color[1], color[2], 1.0)
    return m


MAT_LEATHER = make_mat("LeatherDark", (0.075, 0.038, 0.028), 0.62, 0.0)
MAT_BRASS = make_mat("Brass", (0.72, 0.52, 0.21), 0.3, 0.88)
MAT_PAGE_EDGE = make_mat("PageEdge", (0.74, 0.66, 0.49), 0.9, 0.0)
MAT_PAGE_PLACEHOLDER = make_mat("PageFace", (0.85, 0.79, 0.64), 0.88, 0.0)
MAT_RIBBON = make_mat("Ribbon", (0.32, 0.045, 0.055), 0.55, 0.0)
MAT_GOLD = make_mat("PenGold", (0.86, 0.65, 0.25), 0.22, 0.92)
MAT_LACQUER = make_mat("PenLacquer", (0.06, 0.018, 0.022), 0.2, 0.12)
MAT_DARK_INK = make_mat("DarkInk", (0.015, 0.014, 0.02), 0.35, 0.0)
MAT_SILVER = make_mat("Steel", (0.8, 0.82, 0.85), 0.24, 0.9)
MAT_BLUE_PLASTIC = make_mat("PenBlue", (0.07, 0.24, 0.62), 0.28, 0.0)
MAT_LIGHT_PLASTIC = make_mat("PenIce", (0.74, 0.84, 0.96), 0.26, 0.0)
MAT_INKWELL_GLASS = make_mat("InkGlass", (0.045, 0.032, 0.03), 0.12, 0.05)
MAT_STICKY_TOP = make_mat("StickyYellow", (0.95, 0.86, 0.42), 0.88, 0.0)
MAT_STICKY_SIDE = make_mat("StickySide", (0.86, 0.75, 0.32), 0.9, 0.0)
MAT_PAPER_FRONT = make_mat("PaperFront", (0.82, 0.73, 0.54), 0.92, 0.0)
MAT_PAPER_BACK = make_mat("PaperBack", (0.76, 0.67, 0.48), 0.94, 0.0)


def new_group(name, parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.empty_display_size = 0.02
    scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_mesh_obj(name, verts, faces, uvs=None, mats=None, face_mats=None, parent=None, smooth=True):
    """verts/faces/uvs are in glTF space. uvs: per-face list of (u, v_three) per corner, or None."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(v) for v in verts], [], faces)
    if uvs is not None:
        uv_layer = me.uv_layers.new(name="UVMap")
        for poly, fuv in zip(me.polygons, uvs):
            for li, uv in zip(poly.loop_indices, fuv):
                uv_layer.data[li].uv = (uv[0], 1.0 - uv[1])
    if mats:
        for m in mats:
            me.materials.append(m)
    if face_mats is not None:
        for poly, mi in zip(me.polygons, face_mats):
            poly.material_index = mi
    if smooth:
        for poly in me.polygons:
            poly.use_smooth = True
    me.update()
    obj = bpy.data.objects.new(name, me)
    scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def add_bevel(obj, width, segments=3):
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new("Bevel", 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(35)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    # Recompute simple box-ish UVs after bevel so leather bump has sane UVs.
    me = obj.data
    uv_layer = me.uv_layers.active or me.uv_layers.new(name="UVMap")
    mw = obj.matrix_local
    for poly in me.polygons:
        n = poly.normal
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if abs(n.z) >= abs(n.x) and abs(n.z) >= abs(n.y):
                uv = (co.x * 12.0, co.y * 12.0)
            elif abs(n.x) >= abs(n.y):
                uv = (co.y * 12.0, co.z * 12.0)
            else:
                uv = (co.x * 12.0, co.z * 12.0)
            # Stored in Blender UV convention (pre-flip); values are tiling bumps so flip irrelevant.
            uv_layer.data[li].uv = uv


def rounded_box(name, cx, cy, cz, sx, sy, sz, bevel, mat, parent=None, bevel_segments=3):
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    v = [
        (cx - hx, cy - hy, cz - hz), (cx + hx, cy - hy, cz - hz),
        (cx + hx, cy + hy, cz - hz), (cx - hx, cy + hy, cz - hz),
        (cx - hx, cy - hy, cz + hz), (cx + hx, cy - hy, cz + hz),
        (cx + hx, cy + hy, cz + hz), (cx - hx, cy + hy, cz + hz),
    ]
    f = [
        (0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4),
        (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
    ]
    uvs = [[(0, 0), (1, 0), (1, 1), (0, 1)] for _ in f]
    obj = make_mesh_obj(name, v, f, uvs, [mat], parent=parent, smooth=False)
    if bevel > 0:
        add_bevel(obj, bevel, bevel_segments)
        for poly in obj.data.polygons:
            poly.use_smooth = True
    return obj


def lathe(name, profile, segments, mat_list, mat_for_seg=None, parent=None, arc=2 * math.pi, close_caps=True):
    """Revolve (radius, y) profile around local +Y axis. Origin (0,0,0)."""
    verts = []
    faces = []
    uvs = []
    face_mats = []
    closed = abs(arc - 2 * math.pi) < 1e-6
    rings = len(profile)
    cols = segments if closed else segments + 1
    for i in range(rings):
        r, y = profile[i]
        for j in range(cols):
            a = (j / segments) * arc
            verts.append((r * math.cos(a), y, r * math.sin(a)))
    for i in range(rings - 1):
        for j in range(segments):
            j2 = (j + 1) % cols if closed else j + 1
            a = i * cols + j
            b = i * cols + j2
            c = (i + 1) * cols + j2
            d = (i + 1) * cols + j
            # Outward winding for profile running bottom -> top (+Y)
            faces.append((a, d, c, b))
            uvs.append([(j / segments, i / rings), (j / segments, (i + 1) / rings),
                        ((j + 1) / segments, (i + 1) / rings), ((j + 1) / segments, i / rings)])
            face_mats.append(mat_for_seg[i] if mat_for_seg else 0)
    if close_caps:
        # bottom cap
        r0, y0 = profile[0]
        if r0 > 1e-6:
            ci = len(verts)
            verts.append((0, y0, 0))
            for j in range(segments):
                j2 = (j + 1) % cols
                faces.append((ci, j, j2))
                uvs.append([(0.5, 0.5)] * 3)
                face_mats.append(mat_for_seg[0] if mat_for_seg else 0)
        r1, y1 = profile[-1]
        if r1 > 1e-6:
            ci = len(verts)
            verts.append((0, y1, 0))
            base = (rings - 1) * cols
            for j in range(segments):
                j2 = (j + 1) % cols
                faces.append((ci, base + j2, base + j))
                uvs.append([(0.5, 0.5)] * 3)
                face_mats.append(mat_for_seg[rings - 2] if mat_for_seg else 0)
    return make_mesh_obj(name, verts, faces, uvs, mat_list, face_mats, parent=parent, smooth=True)


# =====================================================================================
# 1. OPEN DIARY
# =====================================================================================
diary_set = new_group("DiarySet")
left_half = new_group("LeftHalf", diary_set)
right_half = new_group("RightHalf", diary_set)

# Spine: narrow half-round leather back wrapping from left cover edge to right cover edge at back (-Z).
# Cross-section radius ~15 mm, centred at (0, y, -0.0015), outer back reaching z ~ -0.0145.
spine_verts = []
spine_faces = []
spine_uvs = []
NSP = 20
for iy, yy in enumerate((-COVER_H / 2 + 0.001, COVER_H / 2 - 0.001)):
    for i in range(NSP + 1):
        a = math.pi * (i / NSP)  # 0..pi: (-r,0) -> (0,-r) -> (+r,0)
        x = -math.cos(a) * 0.0155
        z = -0.0018 - math.sin(a) * 0.0125
        spine_verts.append((x, yy, z))
for i in range(NSP):
    # Check normal outward: at i=0 (x=-0.0155, z=-0.0018), next i has x increasing (+X), next y row is +Y
    # Face (a, b, c, d) with b = i+1 (along +X at left, tangent curves around), d = next y (+Y):
    # At a=pi/2 (bottom-most back point): tangent +X, +Y -> X cross Y = +Z (inward!). Reverse -> outward (-Z).
    spine_faces.append((i, NSP + 1 + i, NSP + 2 + i, i + 1))
    spine_uvs.append([(i / NSP, 0), (i / NSP, 1), ((i + 1) / NSP, 1), ((i + 1) / NSP, 0)])
spine_obj = make_mesh_obj("Spine", spine_verts, spine_faces, spine_uvs, [MAT_LEATHER], parent=diary_set)
sol = spine_obj.modifiers.new("Solidify", 'SOLIDIFY')
sol.thickness = 0.002
bpy.context.view_layer.objects.active = spine_obj
bpy.ops.object.select_all(action='DESELECT')
spine_obj.select_set(True)
bpy.ops.object.modifier_apply(modifier=sol.name)

# Raised leather bands across the spine (classic hand-bound diary detail).
for bi, by in enumerate((-0.078, -0.039, 0.0, 0.039, 0.078)):
    band_v = []
    band_f = []
    for iy, yy in enumerate((by - 0.0022, by + 0.0022)):
        for i in range(NSP + 1):
            a = math.pi * (i / NSP)
            x = -math.cos(a) * 0.0165
            z = -0.0025 - math.sin(a) * 0.0135
            band_v.append((x, yy, z))
    for i in range(NSP):
        band_f.append((i, NSP + 1 + i, NSP + 2 + i, i + 1))
    band = make_mesh_obj(f"SpineBand{bi}", band_v, band_f, None, [MAT_LEATHER], parent=diary_set)
    solb = band.modifiers.new("Solidify", 'SOLIDIFY')
    solb.thickness = 0.0015
    bpy.context.view_layer.objects.active = band
    bpy.ops.object.select_all(action='DESELECT')
    band.select_set(True)
    bpy.ops.object.modifier_apply(modifier=solb.name)

# Covers: bottom leather boards (z below 0) plus brass corner caps on the four OUTER corners only.
lc = rounded_box("LeftCover", -COVER_W / 2 + 0.0005, 0, -0.0036, COVER_W, COVER_H, 0.0056, 0.0012, MAT_LEATHER, parent=left_half)
rc = rounded_box("RightCover", COVER_W / 2 - 0.0005, 0, -0.0036, COVER_W, COVER_H, 0.0056, 0.0012, MAT_LEATHER, parent=right_half)


def brass_corners(name, side, parent):
    # Brass protectors on the two outer corners of each cover (never near the spine gutter).
    verts, faces, uvs = [], [], []
    corners = [
        (side * (COVER_W - 0.0015), COVER_H / 2 - 0.0015, -side, -1),
        (side * (COVER_W - 0.0015), -COVER_H / 2 + 0.0015, -side, 1),
    ]
    for (cx, cy, dxs, dys) in corners:
        base = len(verts)
        w, d, h = 0.013, 0.013, 0.0062
        poly = [
            (0, 0), (dxs * w, 0), (dxs * w, dys * d * 0.32),
            (dxs * w * 0.32, dys * d * 0.32), (dxs * w * 0.32, dys * d), (0, dys * d),
        ]
        pts = [(cx + px, cy + py) for px, py in poly]
        area = sum(pts[i][0] * pts[(i + 1) % 6][1] - pts[(i + 1) % 6][0] * pts[i][1] for i in range(6))
        if area < 0:
            pts.reverse()
        for z in (-0.0068, -0.0068 + h):
            for px, py in pts:
                verts.append((px, py, z))
        n = 6
        # bottom face (-Z) winding CW when viewed from +Z, top face (+Z) CCW
        faces.append(tuple(base + i for i in range(n - 1, -1, -1)))
        faces.append(tuple(base + n + i for i in range(n)))
        for i in range(n):
            i2 = (i + 1) % n
            faces.append((base + i, base + i2, base + n + i2, base + n + i))
        for f in faces[-(n + 2):]:
            uvs.append([(verts[k][0] * 20, verts[k][1] * 20) for k in f])
    obj = make_mesh_obj(name, verts, faces, uvs, [MAT_BRASS], parent=parent, smooth=False)
    add_bevel(obj, 0.0005, 2)
    return obj


brass_corners("LeftBrass", -1, left_half)
brass_corners("RightBrass", 1, right_half)


def page_stack(name, side, parent):
    """Closed curved page block: top follows page_top_z, sides have thickness-scaled UVs."""
    NX, NY = 40, 8
    verts = []
    faces = []
    uvs = []
    face_mats = []

    def px(t, y):
        return side * (SPINE_GAP + t * PAGE_W), y

    # Top grid
    for ix in range(NX + 1):
        t = ix / NX
        z = page_top_z(t * PAGE_W)
        for iy in range(NY + 1):
            y = -PAGE_H / 2 + (iy / NY) * PAGE_H
            x, yy = px(t, y)
            verts.append((x, yy, z))
    stride = NY + 1
    for ix in range(NX):
        for iy in range(NY):
            a = ix * stride + iy
            b = (ix + 1) * stride + iy
            c = (ix + 1) * stride + (iy + 1)
            d = ix * stride + (iy + 1)
            # In page_stack, t = ix/NX is distance from spine, so x increases with ix for side>0
            # and decreases with ix for side<0. Orient every top quad so its normal is +Z.
            quad = (a, b, c, d) if side > 0 else (a, d, c, b)
            fuv = [(ix / NX, iy / NY), ((ix + 1) / NX, iy / NY),
                   ((ix + 1) / NX, (iy + 1) / NY), (ix / NX, (iy + 1) / NY)]
            if side < 0:
                fuv = [(u[0], u[1]) for u in [(ix / NX, iy / NY), (ix / NX, (iy + 1) / NY),
                                              ((ix + 1) / NX, (iy + 1) / NY), ((ix + 1) / NX, iy / NY)]]
            faces.append(quad)
            uvs.append(fuv)
            face_mats.append(0)  # placeholder top, covered by PageLeft/PageRight

    # Side strips: fore-edge (t=1), top edge (y=+H/2), bottom edge (y=-H/2).
    # Each side vertex ring follows top z then bottom z so block cross-section is clean.
    def add_side_line(samples, uv_len_fn):
        ring_start = len(verts)
        for (t, y, is_top) in samples:
            x, yy = px(t, y)
            z = page_top_z(t * PAGE_W) if is_top else -0.001
            verts.append((x, yy, z))
        # Build quads between top & bottom pairs along the line
        count = len(samples) // 2
        for k in range(count - 1):
            t0, y0, _ = samples[k]
            t1, y1, _ = samples[k + 1]
            a = ring_start + k
            b = ring_start + k + 1
            c = ring_start + count + (k + 1)
            d = ring_start + count + k
            # Orient outward depending on line direction
            e1 = Vector(verts[b]) - Vector(verts[a])
            e2 = Vector(verts[d]) - Vector(verts[a])
            nrm = e1.cross(e2)
            cx = side * (SPINE_GAP + (t0 + t1) * 0.5 * PAGE_W)
            cy = (y0 + y1) * 0.5
            outward = Vector((cx * (0 if abs(y0) > 0.11 else 1), cy if abs(y0) > 0.11 else 0, 0))
            if nrm.dot(outward) < 0:
                faces.append((a, d, c, b))
                uvs.append([(uv_len_fn(t0, y0), 1), (uv_len_fn(t1, y1), 1),
                            (uv_len_fn(t1, y1), 0), (uv_len_fn(t0, y0), 0)])
            else:
                faces.append((a, b, c, d))
                uvs.append([(uv_len_fn(t0, y0), 1), (uv_len_fn(t1, y1), 1),
                            (uv_len_fn(t1, y1), 0), (uv_len_fn(t0, y0), 0)])
            face_mats.append(1)

    # Fore-edge: samples pairs (top, bottom)
    fe = []
    for k in range(25):
        y = -PAGE_H / 2 + (k / 24) * PAGE_H
        fe.append((1.0, y, True))
    for k in range(25):
        y = -PAGE_H / 2 + ((24 - k) / 24) * PAGE_H
        fe.append((1.0, y, False))
    # Build fore-edge explicitly without ring trick confusion:
    fe_top = [(1.0, -PAGE_H / 2 + (k / 24) * PAGE_H, True) for k in range(25)]
    fe_bot = [(1.0, -PAGE_H / 2 + (k / 24) * PAGE_H, False) for k in range(25)]
    base = len(verts)
    for (t, y, it) in fe_top + fe_bot:
        x, yy = px(t, y)
        verts.append((x, yy, page_top_z(t * PAGE_W) if it else -0.001))
    for k in range(24):
        # outward is +X for side=+1
        quad = (base + k, base + 25 + k, base + 25 + k + 1, base + k + 1)
        if side < 0:
            quad = tuple(reversed(quad))
        # UV: u along Y, v along thickness (so stripes are horizontal page layers!)
        faces.append(quad)
        u0 = k / 24 * 4.0
        u1 = (k + 1) / 24 * 4.0
        uvs.append([(u0, 1), (u0, 0), (u1, 0), (u1, 1)])
        face_mats.append(1)

    for y_val, flip in ((PAGE_H / 2, False), (-PAGE_H / 2, True)):
        base = len(verts)
        for k in range(NX + 1):
            t = k / NX
            x, yy = px(t, y_val)
            verts.append((x, yy, page_top_z(t * PAGE_W)))
        for k in range(NX + 1):
            t = k / NX
            x, yy = px(t, y_val)
            verts.append((x, yy, -0.001))
        for k in range(NX):
            quad = (base + k, base + NX + 1 + k, base + NX + 2 + k, base + k + 1)
            # Test outward direction along +Y or -Y
            p0, p1, p2 = Vector(verts[quad[0]]), Vector(verts[quad[1]]), Vector(verts[quad[2]])
            nrm = (p1 - p0).cross(p2 - p0)
            if nrm.y * y_val < 0:
                quad = tuple(reversed(quad))
            faces.append(quad)
            uvs.append([(k / NX * 3, 1), (k / NX * 3, 0), ((k + 1) / NX * 3, 0), ((k + 1) / NX * 3, 1)])
            face_mats.append(1)

    obj = make_mesh_obj(name, verts, faces, uvs, [MAT_PAGE_PLACEHOLDER, MAT_PAGE_EDGE], face_mats, parent=parent, smooth=True)
    return obj


def top_page(name, side, parent):
    NX, NY = 40, 8
    verts, faces, uvs = [], [], []
    for ix in range(NX + 1):
        # u=0 at outer left for left page, u=0 at spine for right page (so canvas reads L->R!)
        s = ix / NX  # 0..1 across text canvas width
        t = (1.0 - s) if side < 0 else s  # distance fraction from spine
        x = side * (SPINE_GAP + t * PAGE_W)
        z = page_top_z(t * PAGE_W) + 0.00025
        for iy in range(NY + 1):
            v_three = iy / NY  # 0 bottom -> 1 top
            y = -PAGE_H / 2 + v_three * PAGE_H
            verts.append((x, y, z))
    stride = NY + 1
    for ix in range(NX):
        for iy in range(NY):
            a = ix * stride + iy
            b = (ix + 1) * stride + iy
            c = (ix + 1) * stride + (iy + 1)
            d = ix * stride + (iy + 1)
            # x increases with ix on both sides here (left uses t = 1 - s), y increases with iy:
            # (a, b, c, d) has normal +X cross +Y = +Z on both pages.
            faces.append((a, b, c, d))
            uvs.append([(ix / NX, iy / NY), ((ix + 1) / NX, iy / NY),
                        ((ix + 1) / NX, (iy + 1) / NY), (ix / NX, (iy + 1) / NY)])
    return make_mesh_obj(name, verts, faces, uvs, [MAT_PAGE_PLACEHOLDER], parent=parent, smooth=True)


page_stack("PageBlockLeft", -1, left_half)
page_stack("PageBlockRight", 1, right_half)
top_page("PageLeft", -1, left_half)
top_page("PageRight", 1, right_half)

# Ribbon bookmark hanging out of the bottom of the gutter, slightly curved and splayed.
bm_verts = []
bm_faces = []
bm_uvs = []
NBM = 12
for i in range(NBM + 1):
    t = i / NBM
    y = -0.02 - t * 0.148
    z = 0.016 * (1 - min(1, t * 2.5)) - 0.007 + 0.001
    # Let the tail drop below the cover and curl slightly toward viewer
    if y < -COVER_H / 2:
        drop = (-COVER_H / 2 - y)
        z -= drop * 0.25
    w = 0.0052 * (1.0 - 0.15 * t)
    cx = 0.001 + t * t * 0.009
    bm_verts.append((cx - w / 2, y, z))
    bm_verts.append((cx + w / 2, y, z))
for i in range(NBM):
    a = i * 2
    bm_faces.append((a, a + 1, a + 3, a + 2))
    bm_uvs.append([(0, i / NBM), (1, i / NBM), (1, (i + 1) / NBM), (0, (i + 1) / NBM)])
bm = make_mesh_obj("Bookmark", bm_verts, bm_faces, bm_uvs, [MAT_RIBBON], parent=diary_set, smooth=True)

# =====================================================================================
# 2. CRUMPLED PAPER NOTE (from note-father.glb, planar UVs)
# =====================================================================================
paper_set = new_group("PaperSet")
paper_note_obj = None

bpy.ops.import_scene.gltf(filepath=SRC_NOTE)
imported_meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name != 'PageLeft']
# Find the newly imported mesh (not ours): imported ones have Material.001
imported_meshes = [o for o in imported_meshes if any(m and m.name.startswith('Material.001') for m in o.data.materials)]
if not imported_meshes:
    raise RuntimeError("note-father.glb mesh not found")
src_obj = imported_meshes[0]
mw = src_obj.matrix_world.copy()
me_src = src_obj.data

raw_verts = []
for v in me_src.vertices:
    wb = mw @ v.co
    # Flat note in glTF space: (gx, gy=thickness, gz=depth) = (wb.x, wb.z, -wb.y)
    gx, gy, gz = wb.x, wb.z, -wb.y
    # Stand upright facing +Z: X = gx, Y = -gz (character up), Z = gy (surface normal +Z)
    raw_verts.append((gx, -gz, gy))

xmin = min(v[0] for v in raw_verts)
xmax = max(v[0] for v in raw_verts)
ymin = min(v[1] for v in raw_verts)
ymax = max(v[1] for v in raw_verts)
zmin = min(v[2] for v in raw_verts)
zmax = max(v[2] for v in raw_verts)
TARGET_W = 0.236
scale = TARGET_W / (xmax - xmin)
cx = (xmin + xmax) / 2
cy = (ymin + ymax) / 2
cz = (zmin + zmax) / 2

# Compress fold relief to 55% so creases read as real paper rather than thick cardboard.
p_verts = [((x - cx) * scale, (y - cy) * scale, (z - cz) * scale * 0.55) for (x, y, z) in raw_verts]
p_faces = []
p_uvs = []
p_mats = []
for poly in me_src.polygons:
    idx = list(poly.vertices)
    # Outward normal of this face from transformed positions
    v0, v1, v2 = Vector(p_verts[idx[0]]), Vector(p_verts[idx[1]]), Vector(p_verts[idx[2]])
    n = (v1 - v0).cross(v2 - v0)
    pts_uv = []
    for i in idx:
        x, y, z = p_verts[i]
        u = (x / TARGET_W) + 0.5
        # Tiny inset so border texels never clamp at edges; v_three = 1 at top (Y max)
        v_three = (y / (TARGET_W * (ymax - ymin) / (xmax - xmin))) + 0.5
        pts_uv.append((0.02 + 0.96 * u, 0.02 + 0.96 * v_three))
    if n.z > 0:
        p_faces.append(tuple(idx))
        p_uvs.append(pts_uv)
        p_mats.append(0)
    else:
        # Flip winding so normal points -Z / outward on back & side faces
        p_faces.append(tuple(reversed(idx)))
        p_uvs.append(list(reversed(pts_uv)))
        p_mats.append(1)

paper_note_obj = make_mesh_obj("PaperNote", p_verts, p_faces, p_uvs, [MAT_PAPER_FRONT, MAT_PAPER_BACK], p_mats, parent=paper_set, smooth=True)

# Remove the imported source objects from the scene (not part of the export).
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH' and any(m and m.name.startswith('Material.001') for m in o.data.materials):
        bpy.data.objects.remove(o, do_unlink=True)
for o in list(bpy.context.scene.objects):
    if o.name in ('convert', 'Sketchfab_model') and o.type == 'EMPTY' and o.parent is None:
        bpy.data.objects.remove(o, do_unlink=True)

# =====================================================================================
# 3. YELLOW STICKY NOTE (square pad, curled corner, clean planar UVs)
# =====================================================================================
sticky_set = new_group("StickySet")
SW, SH = 0.158, 0.158


def sticky_z(u, v):
    """u: 0 left -> 1 right, v: 0 bottom -> 1 top. Gentle bow + lifted bottom-right corner."""
    bow = 0.0018 * math.sin(math.pi * u) * math.sin(math.pi * v)
    # curl at bottom-right (u near 1, v near 0)
    du = max(0.0, (u - 0.72) / 0.28)
    dv = max(0.0, (0.26 - v) / 0.26)
    curl = 0.0075 * (du ** 1.6) * (dv ** 1.6)
    return bow + curl


NX, NY = 32, 32
s_verts = []
for iy in range(NY + 1):
    v = iy / NY
    for ix in range(NX + 1):
        u = ix / NX
        s_verts.append(((u - 0.5) * SW, (v - 0.5) * SH, sticky_z(u, v)))
s_faces = []
s_uvs = []
stride = NX + 1
for iy in range(NY):
    for ix in range(NX):
        a = iy * stride + ix
        b = a + 1
        c = a + stride + 1
        d = a + stride
        s_faces.append((a, b, c, d))
        s_uvs.append([(ix / NX, iy / NY), ((ix + 1) / NX, iy / NY),
                      ((ix + 1) / NX, (iy + 1) / NY), (ix / NX, (iy + 1) / NY)])
sticky_note = make_mesh_obj("StickyNote", s_verts, s_faces, s_uvs, [MAT_STICKY_TOP], parent=sticky_set, smooth=True)
# Give top sheet thin solidify for edge thickness; keep planar UVs on top intact via simple thickness box sides?
# Solidify preserves UVs on the top face and copies to rim; fine.

# Stack of sheets underneath (slightly fanned offsets)
for k in range(1, 5):
    pad_grp = rounded_box(
        f"PadSheet{k}", -0.0006 * k, 0.0004 * k, -0.0012 * k - 0.0007,
        SW * 0.998, SH * 0.998, 0.0011, 0.0002, MAT_STICKY_SIDE, parent=sticky_set, bevel_segments=1
    )

# StickyNote must sit on top of pad: lift it slightly above sheet 1 (sheet 1 top = -0.0014 + 0.00055 = -0.00085)
sticky_note.location = (0, 0, 0)
# (top surface at z ~ 0..0.009, pad sheets below at negative z — clean separation)


# =====================================================================================
# 4. FOUNTAIN PEN — origin at nib tip, barrel along +Y
# =====================================================================================
fp_root = new_group("FountainPen")

# Nib: sculpted pointed leaf shape (gold), from y=0 to y=0.021
nib_profile_r = 1.0
nib_verts = []
nib_faces = []
NSEG_N = 16
# Cross sections (y, halfWidth, halfThickness)
sections = [
    (0.0, 0.00018, 0.00012),
    (0.0035, 0.0016, 0.00035),
    (0.0085, 0.0031, 0.00055),
    (0.0140, 0.0033, 0.00065),
    (0.0190, 0.0025, 0.0007),
    (0.0225, 0.0028, 0.0010),
]
for (y, hw, ht) in sections:
    for i in range(NSEG_N):
        a = (i / NSEG_N) * 2 * math.pi
        nib_verts.append((hw * math.cos(a), y, ht * math.sin(a)))
for s in range(len(sections) - 1):
    for i in range(NSEG_N):
        i2 = (i + 1) % NSEG_N
        a = s * NSEG_N + i
        b = s * NSEG_N + i2
        c = (s + 1) * NSEG_N + i2
        d = (s + 1) * NSEG_N + i
        nib_faces.append((a, d, c, b))
nib = make_mesh_obj("FpNib", nib_verts, nib_faces, None, [MAT_GOLD], parent=fp_root)
# Slit + breather hole on nib front (tiny dark details so nib reads at close range)
slit = rounded_box("FpNibSlit", 0, 0.0075, 0.00052, 0.00028, 0.011, 0.0002, 0.0, MAT_DARK_INK, parent=fp_root, bevel_segments=1)

# Grip section: glossy black tapered from nib collar to barrel
grip_prof = [
    (0.0022, 0.0205), (0.0034, 0.023), (0.0043, 0.034), (0.0052, 0.047), (0.0056, 0.052),
]
lathe("FpGrip", grip_prof, 24, [MAT_LACQUER], parent=fp_root)

# Gold trim rings + main lacquer barrel + gold band + rounded finial
barrel_prof = [
    (0.0054, 0.0515), (0.0059, 0.0522), (0.0059, 0.0536), (0.0055, 0.0542),
    (0.0064, 0.062), (0.0068, 0.085), (0.0067, 0.112), (0.0062, 0.126), (0.0045, 0.132), (0.0005, 0.134),
]
lathe("FpBarrel", barrel_prof, 28, [MAT_LACQUER], parent=fp_root)

band_prof = [
    (0.0065, 0.055), (0.0066, 0.0552), (0.0066, 0.0572), (0.0065, 0.0574),
]
lathe("FpBand", band_prof, 28, [MAT_GOLD], parent=fp_root)

# Pocket clip on +X side of barrel
clip = rounded_box("FpClip", 0.0070, 0.108, 0.0, 0.0012, 0.034, 0.0034, 0.0004, MAT_GOLD, parent=fp_root, bevel_segments=2)


# =====================================================================================
# 5. BALLPOINT PEN — origin at ball tip, barrel along +Y (classic click stick pen)
# =====================================================================================
bp_root = new_group("BallpointPen")

bp_nose_prof = [
    (0.0004, 0.0), (0.0016, 0.003), (0.0026, 0.009), (0.0040, 0.017), (0.0043, 0.020),
]
lathe("BpNose", bp_nose_prof, 24, [MAT_SILVER], parent=bp_root)

bp_grip_prof = [
    (0.0043, 0.020), (0.0048, 0.024), (0.0049, 0.040), (0.0047, 0.044),
]
lathe("BpGrip", bp_grip_prof, 24, [MAT_BLUE_PLASTIC], parent=bp_root)

bp_barrel_prof = [
    (0.0047, 0.044), (0.0048, 0.048), (0.0048, 0.118), (0.0045, 0.121),
]
lathe("BpBarrel", bp_barrel_prof, 24, [MAT_LIGHT_PLASTIC], parent=bp_root)

bp_cap_prof = [
    (0.0046, 0.121), (0.0050, 0.122), (0.0050, 0.133), (0.0042, 0.137), (0.0005, 0.138),
]
lathe("BpCap", bp_cap_prof, 24, [MAT_BLUE_PLASTIC], parent=bp_root)

bp_ring_prof = [
    (0.0049, 0.045), (0.0050, 0.0452), (0.0050, 0.047), (0.0049, 0.0472),
]
lathe("BpBand", bp_ring_prof, 24, [MAT_BLUE_PLASTIC], parent=bp_root)

bp_clip = rounded_box("BpClip", 0.0056, 0.121, 0.0, 0.0011, 0.03, 0.0030, 0.0003, MAT_BLUE_PLASTIC, parent=bp_root, bevel_segments=2)


# =====================================================================================
# 6. INKWELL — origin at base centre
# =====================================================================================
ink_root = new_group("Inkwell")
# Octagonal bottle body via lathe with 8 segments (flat shading for glass facets)
bottle_prof = [
    (0.018, 0.0), (0.021, 0.003), (0.021, 0.024), (0.014, 0.032), (0.010, 0.034), (0.010, 0.039), (0.007, 0.039), (0.007, 0.034),
]
ink_bottle = lathe("InkBottle", bottle_prof, 8, [MAT_INKWELL_GLASS], parent=ink_root, close_caps=True)
for poly in ink_bottle.data.polygons:
    poly.use_smooth = False
# Brass collar ring
collar_prof = [(0.0105, 0.0325), (0.0118, 0.033), (0.0118, 0.037), (0.0105, 0.0375)]
lathe("InkCollar", collar_prof, 24, [MAT_BRASS], parent=ink_root)
# Glossy black ink surface inside mouth
ink_surface = lathe("InkSurface", [(0.0072, 0.0355), (0.0001, 0.0355)], 20, [MAT_DARK_INK], parent=ink_root)
# Brass cap resting beside bottle (tilted little cone-cap)
cap = lathe("InkCap", [(0.0085, 0), (0.009, 0.001), (0.006, 0.012), (0.002, 0.016), (0.0002, 0.0165)], 20, [MAT_BRASS], parent=ink_root)
# Bottle-local +Y is up off the desk, so cap rests with its base on y=0 and sits on the outer (-X) side.
cap.location = (-0.034, 0.0, 0.004)
cap.rotation_euler = (math.radians(8), 0, math.radians(-10))


# =====================================================================================
# Export
# =====================================================================================
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format='GLB',
    export_yup=True,
    export_apply=False,
    export_texcoords=True,
    export_normals=True,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
    export_extras=False,
)
print("EXPORTED:", OUT_GLB, os.path.getsize(OUT_GLB), "bytes")
