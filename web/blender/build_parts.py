# Builds the detailed hardware models of the 3D views in Blender and exports them as GLB
# files in web/blender/raw/; `npm run models` then compresses them (meshopt) into
# web/public/models/.
#
# Run with Blender's Python module (pip install bpy==5.2.*), from the repository root:
#   python web/blender/build_parts.py            # every part, both levels of detail
#   python web/blender/build_parts.py hall cmg   # only these parts
#   cd web && npm run models                     # compress into public/models
#
# Conventions, so that a model drops in where the primitive version was:
# - Axes are the three.js ones (Y up); the exporter runs with export_yup=False, so what is
#   modelled here along +Y is +Y in the browser. Units are metres, at real size.
# - Each part has the same origin and orientation as its function in parts.tsx / scene.tsx.
# - Every material is named "<budget line>|<look>" (e.g. "propulsion|steel"). The site swaps
#   it for the matching shared material of kit.tsx, so hovering a budget line still lights the
#   part, and every look stays editable in one place. "_|<name>" keeps the GLB material.
# - Two levels of detail: lod0 (bevelled edges, fine curves, bolts) for High and Ultra,
#   lod1 (no bevels, coarse curves, no small parts) for Mid. Low keeps the primitives.
import math
import os
import sys

import bpy  # noqa: I001  (bpy first: it provides bmesh and mathutils)
import bmesh
from mathutils import Euler, Matrix, Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw")
TAU = math.tau

# Preview colours only (the site replaces these): base colour, metallic, roughness.
PREVIEW = {
    "aluminium": ((0.72, 0.75, 0.78), 0.85, 0.42), "anodised": ((0.2, 0.22, 0.26), 0.6, 0.58),
    "darkMetal": ((0.1, 0.11, 0.13), 0.7, 0.52), "steel": ((0.55, 0.57, 0.62), 0.9, 0.4),
    "copper": ((0.78, 0.48, 0.29), 1, 0.28), "gold": ((0.83, 0.65, 0.25), 1, 0.25),
    "whitePaint": ((0.93, 0.94, 0.96), 0.02, 0.6), "carbon": ((0.14, 0.15, 0.17), 0.35, 0.38),
    "ceramic": ((0.95, 0.93, 0.9), 0, 0.85), "pcb": ((0.12, 0.35, 0.23), 0.2, 0.55),
    "glass": ((0.025, 0.06, 0.12), 0.65, 0.12),
    "coldBlue": ((0.25, 0.52, 0.85), 0.3, 0.45), "hotRed": ((0.83, 0.33, 0.24), 0.3, 0.45),
    "hoseGrey": ((0.48, 0.5, 0.54), 0.2, 0.7), "harness": ((0.16, 0.17, 0.18), 0.1, 0.8),
    "harnessOrange": ((0.85, 0.48, 0.17), 0.1, 0.7), "batteryCase": ((0.35, 0.38, 0.43), 0.55, 0.5),
    "mli": ((0.85, 0.66, 0.3), 0.9, 0.35), "mliSilver": ((0.79, 0.82, 0.86), 0.95, 0.3),
    "trayCompute": ((0.3, 0.32, 0.36), 0.6, 0.45), "laser": ((1, 0.2, 0.5), 0, 1),
    "ledBlue": ((0.1, 0.5, 1), 0, 1), "ledGreen": ((0.1, 1, 0.4), 0, 1),
}
# Materials kept as they are in the GLB (parts drawn outside a budget line, like the astronaut).
OWN = {
    "suit": ((0.92, 0.92, 0.9), 0.0, 0.8), "suitSoft": ((0.86, 0.86, 0.83), 0.0, 0.9),
    "visor": ((0.85, 0.64, 0.25), 1.0, 0.1), "stripe": ((0.75, 0.12, 0.1), 0.0, 0.7),
    "joint": ((0.6, 0.62, 0.66), 0.8, 0.35), "boot": ((0.75, 0.75, 0.72), 0.0, 0.85),
    "glove": ((0.88, 0.88, 0.86), 0.0, 0.85), "panel": ((0.2, 0.22, 0.25), 0.4, 0.5),
}

LOD = 0  # set per build


def detail(fine, coarse):
    return fine if LOD == 0 else coarse


def segs(n):
    return n if LOD == 0 else max(8, n // 2)


# ---------------------------------------------------------------- scene and materials

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    k, look = name.split("|")
    col, metal, rough = (OWN if k == "_" else PREVIEW).get(look, ((0.7, 0.7, 0.7), 0.3, 0.6))
    m.diffuse_color = (*col, 1)
    m.metallic = metal
    m.roughness = rough
    try:
        bsdf = m.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (*col, 1)
            bsdf.inputs["Metallic"].default_value = metal
            bsdf.inputs["Roughness"].default_value = rough
    except AttributeError:
        pass
    return m


def place(o, mat, pos=(0, 0, 0), rot=(0, 0, 0), pre=Matrix.Identity(4), bevel=0.0, bevel_segs=2):
    """Sets the transform, the material and an optional bevel, then bakes it all into the mesh."""
    o.matrix_world = Matrix.Translation(Vector(pos)) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ pre
    o.data.materials.clear()
    o.data.materials.append(material(mat))
    if bevel > 0 and LOD == 0:
        b = o.modifiers.new("bevel", "BEVEL")
        b.width = bevel
        b.segments = bevel_segs
        b.limit_method = "ANGLE"
        b.angle_limit = math.radians(40)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


# Blender cylinders run along Z; three.js ones along Y. This turns Z into Y.
ZY = Matrix.Rotation(-math.pi / 2, 4, "X")


def box(mat, size, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return place(o, mat, pos, rot, bevel=bevel)


def cyl(mat, r, h, pos=(0, 0, 0), rot=(0, 0, 0), r2=None, seg=32, bevel=0.0):
    """Cylinder along Y like THREE.CylinderGeometry: r at the top (+Y), r2 at the bottom."""
    n = segs(seg)
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=h)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r2, radius2=r, depth=h)
    return place(bpy.context.active_object, mat, pos, rot, pre=ZY, bevel=bevel)


def sphere(mat, r, pos=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), seg=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs(seg), ring_count=segs(seg) // 2, radius=r)
    o = bpy.context.active_object
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.shade_smooth()
    return place(o, mat, pos, rot)


def torus(mat, R, r, pos=(0, 0, 0), rot=(0, 0, 0), seg=48, minor=12):
    """Torus in the XY plane (axis Z), like THREE.TorusGeometry."""
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=segs(seg), minor_segments=segs(minor))
    bpy.ops.object.shade_smooth()
    return place(bpy.context.active_object, mat, pos, rot)


def lathe(mat, profile, pos=(0, 0, 0), rot=(0, 0, 0), seg=48, closed=True, smooth=True):
    """Revolves a (radius, y) profile about Y. Cylindrical UVs: u around, v along the profile."""
    me = bpy.data.meshes.new("lathe")
    bm = bmesh.new()
    vs = [bm.verts.new((r, y, 0)) for r, y in profile]
    es = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
    if closed:
        es.append(bm.edges.new((vs[-1], vs[0])))
    bmesh.ops.spin(bm, geom=vs + es, cent=(0, 0, 0), axis=(0, 1, 0), angle=TAU, steps=segs(seg), use_merge=True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.new()
    for f in bm.faces:
        cx = sum(l.vert.co.x for l in f.loops)
        cz = sum(l.vert.co.z for l in f.loops)
        ac = math.atan2(cz, cx)
        for l in f.loops:
            a = math.atan2(l.vert.co.z, l.vert.co.x)
            if abs(a - ac) > math.pi:  # keep one face on one side of the seam
                a += TAU if a < ac else -TAU
            l[uv].uv = (a / TAU + 0.5, l.vert.co.y + Vector((l.vert.co.x, l.vert.co.z)).length)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        me.shade_smooth()
    o = bpy.data.objects.new("lathe", me)
    bpy.context.collection.objects.link(o)
    return place(o, mat, pos, rot)


def ring(mat, ro, ri, h, pos=(0, 0, 0), rot=(0, 0, 0), seg=48):
    """Flat annulus of thickness h along Y, centred on pos."""
    return lathe(mat, [(ri, -h / 2), (ro, -h / 2), (ro, h / 2), (ri, h / 2)], pos, rot, seg, smooth=False)


def rod(mat, a, b, r, seg=12):
    a, b = Vector(a), Vector(b)
    d = b - a
    if d.length < 1e-6:
        return None
    q = Vector((0, 1, 0)).rotation_difference(d.normalized())
    n = segs(seg)
    bpy.ops.mesh.primitive_cylinder_add(vertices=n, radius=r, depth=d.length)
    o = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    o.matrix_world = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4() @ ZY
    return _bake(o, mat)


def _bake(o, mat):
    o.data.materials.clear()
    o.data.materials.append(material(mat))
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def pipe(mat, points, r, bend=0.05, seg=10):
    """Tube along a polyline with rounded corners (Bezier curve with a round bevel)."""
    cu = bpy.data.curves.new("pipe", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = detail(3, 1)
    cu.use_fill_caps = True
    pts = [Vector(p) for p in points]
    path = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, p, b = pts[i - 1], pts[i], pts[i + 1]
        c = min(bend, (p - a).length / 2, (b - p).length / 2)
        path += [p - (p - a).normalized() * c, p, p + (b - p).normalized() * c]
    path.append(pts[-1])
    sp = cu.splines.new("POLY") if LOD else cu.splines.new("NURBS")
    sp.points.add(len(path) - 1)
    for i, p in enumerate(path):
        sp.points[i].co = (*p, 1)
    if not LOD:
        sp.order_u = 3
        sp.use_endpoint_u = True
        sp.resolution_u = 6
    o = bpy.data.objects.new("pipe", cu)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(material(mat))
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.shade_smooth()
    return o


def bolts(mat, radius, n, y, r=0.006, h=0.006, axis_rot=(0, 0, 0), offset=0.0):
    """A circle of hex bolt heads on a flange (lod0 only)."""
    if LOD:
        return
    for i in range(n):
        a = TAU * i / n + offset
        p = Euler(axis_rot, "XYZ").to_matrix() @ Vector((math.cos(a) * radius, y, math.sin(a) * radius))
        cyl(mat, r, h, tuple(p), axis_rot, seg=6)


def export(name):
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    # Clean the joined mesh: weld coincident vertices, then crease by angle for crisp metal edges.
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    # Smooth shading, with hard edges where faces meet at more than 35 degrees (crisp metal edges,
    # round tubes and shells).
    sharp = math.radians(35)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > sharp)
    bm.to_mesh(o.data)
    bm.free()
    # Only the first UV map is used (tiling roughness and blanket textures).
    while len(o.data.uv_layers) > 1:
        o.data.uv_layers.remove(o.data.uv_layers[-1])
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f"{name}.lod{LOD}.glb")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=False, export_apply=True,
        export_materials="EXPORT", export_texcoords=True,
        export_normals=True, export_animations=False, export_cameras=False, export_lights=False,
    )
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    print(f"  {name}.lod{LOD}.glb  {os.path.getsize(path) / 1024:6.1f} KiB  {tris} triangles  {len(o.data.materials)} materials")


# ---------------------------------------------------------------- parts

def hall():
    """Hall thruster, BHT-6000 class (r 0.18 m, 0.16 m long). Exit plane at y=0, fires +Y."""
    P = "propulsion|"
    # front outer pole piece with a rounded lip
    lathe(P + "steel", [(0.127, 0.001), (0.172, 0.001), (0.18, -0.006), (0.18, -0.02), (0.127, -0.02)], seg=64, smooth=False)
    # boron-nitride discharge channel (U section, open to the front)
    lathe(P + "ceramic", [(0.072, 0.003), (0.072, -0.055), (0.128, -0.055), (0.128, 0.003), (0.124, 0.003), (0.124, -0.046),
                          (0.076, -0.046), (0.076, 0.003)], seg=64, smooth=False)
    # anode ring at the bottom of the channel
    ring(P + "darkMetal", 0.122, 0.078, 0.004, (0, -0.044, 0), seg=64)
    # inner pole and centre cap
    lathe(P + "darkMetal", [(0, 0.004), (0.06, 0.004), (0.07, 0.0), (0.07, -0.03), (0, -0.03)], seg=48, smooth=False)
    cyl(P + "steel", 0.012, 0.006, (0, 0.006, 0), seg=16)
    # outer coils on four posts between the poles, inner core
    for i in range(4):
        a = TAU * i / 4 + math.pi / 4
        x, z = math.cos(a) * 0.152, math.sin(a) * 0.152
        cyl(P + "copper", 0.026, 0.1, (x, -0.075, z), seg=20, bevel=0.003)
        cyl(P + "steel", 0.012, 0.11, (x, -0.075, z), seg=12)
        if LOD == 0:
            for k in range(5):
                torus(P + "copper", 0.026, 0.0035, (x, -0.11 + k * 0.017, z), (math.pi / 2, 0, 0), seg=20, minor=6)
    cyl(P + "copper", 0.045, 0.1, (0, -0.075, 0), seg=24)
    # back plate and propellant manifold
    lathe(P + "steel", [(0, -0.125), (0.176, -0.125), (0.18, -0.129), (0.18, -0.142), (0.174, -0.146), (0, -0.146)], seg=64, smooth=False)
    bolts(P + "steel", 0.165, 12, -0.122)
    bolts(P + "steel", 0.15, 12, 0.003, offset=0.13)
    # gimbal mount: three flexure legs to the base plate
    for i in range(3):
        a = TAU * i / 3
        rod(P + "steel", (math.cos(a) * 0.12, -0.146, math.sin(a) * 0.12), (math.cos(a) * 0.09, -0.175, math.sin(a) * 0.09), 0.008)
    box(P + "anodised", (0.3, 0.03, 0.3), (0, -0.19, 0), bevel=0.004)
    # cathode: tube, keeper and orifice, on a bracket beside the body, tilted toward the beam
    cath = Matrix.Translation((0.225, -0.03, 0)) @ Matrix.Rotation(0.35, 4, "Z")
    def cp(x, y, z):
        return tuple(cath @ Vector((x, y, z)))
    cyl(P + "steel", 0.011, 0.16, cp(0, -0.02, 0), (0, 0, 0.35), seg=16)
    cyl(P + "steel", 0.019, 0.035, cp(0, 0.06, 0), (0, 0, 0.35), seg=20, bevel=0.002)
    cyl(P + "darkMetal", 0.006, 0.004, cp(0, 0.079, 0), (0, 0, 0.35), seg=12)
    box(P + "steel", (0.06, 0.012, 0.03), cp(-0.03, -0.05, 0), (0, 0, 0.35))
    pipe(P + "steel", [cp(0, -0.1, 0), (0.24, -0.16, 0.0), (0.12, -0.175, 0.02)], 0.004, bend=0.02)
    pipe(P + "steel", [(0.0, -0.146, 0.05), (0.0, -0.175, 0.06)], 0.005)

    # Insulated feed-throughs and clamped gimbal feet at the aft plate.
    for sign in (-1, 1):
        x = sign * 0.097
        cyl(P + "ceramic", 0.012, 0.035, (x, -0.16, -0.055), seg=12)
        cyl(P + "steel", 0.016, 0.009, (x, -0.172, -0.055), seg=12)
        if not LOD:
            for z in (-0.13, 0.13):
                cyl(P + "steel", 0.009, 0.007, (sign * 0.13, -0.172, z), seg=6)
    if not LOD:
        ring(P + "anodised", 0.16, 0.157, 0.001, (0, 0.0013, 0), seg=64)
        bolts(P + "steel", 0.051, 6, 0.005, r=0.003, h=0.003)
        box(P + "steel", (0.075, 0.014, 0.024), (0.203, -0.071, 0))



def cmg():
    """Control moment gyroscope (ISS class): base, pedestal, gimbal ring, rotor housing. Axis +Y."""
    A = "adcs|"
    box(A + "whitePaint", (1.25, 0.1, 1.25), (0, 0.05, 0), bevel=0.012)
    if LOD == 0:
        for sx in (-1, 1):
            for sz in (-1, 1):
                for t in (-0.25, 0, 0.25):
                    cyl(A + "steel", 0.012, 0.01, (sx * 0.58, 0.105, t), seg=6)
                    cyl(A + "steel", 0.012, 0.01, (t, 0.105, sz * 0.58), seg=6)
    # pedestal with the gimbal motor
    lathe(A + "aluminium", [(0, 0.1), (0.2, 0.1), (0.2, 0.13), (0.13, 0.15), (0.11, 0.38), (0.16, 0.4), (0.16, 0.46), (0, 0.46)], seg=48, smooth=False)
    bolts(A + "steel", 0.175, 10, 0.135)
    cy = 0.45 + 0.6 * 0.7
    # gimbal ring (rectangular section) in the YZ plane, with its bearing housings
    lathe(A + "aluminium", [(0.47, -0.05), (0.55, -0.05), (0.55, 0.05), (0.47, 0.05)], (0, cy, 0), (0, 0, math.pi / 2), seg=72, smooth=False)
    for s in (-1, 1):
        cyl(A + "aluminium", 0.09, 0.12, (0, cy, s * 0.44), (math.pi / 2, 0, 0), seg=24, bevel=0.006)
        cyl(A + "darkMetal", 0.05, 0.14, (0, cy, s * 0.46), (math.pi / 2, 0, 0), seg=16)
    cyl(A + "aluminium", 0.11, 0.1, (0, cy - 0.5, 0), seg=24, bevel=0.006)
    # rotor housing: squashed sphere with an equatorial flange and bolt ring, spin-motor caps
    sphere(A + "whitePaint", 0.4, (0, cy, 0), (1, 0.72, 1), seg=48)
    torus(A + "aluminium", 0.4, 0.018, (0, cy, 0), (math.pi / 2, 0, 0), seg=72, minor=10)
    bolts(A + "steel", 0.405, 24, cy, r=0.007, h=0.012)
    for s in (-1, 1):
        cyl(A + "aluminium", 0.12, 0.05, (0, cy + s * 0.29, 0), seg=32, bevel=0.005)
        cyl(A + "darkMetal", 0.06, 0.03, (0, cy + s * 0.32, 0), seg=24)
    # electronics box and harness on the base
    box(A + "anodised", (0.32, 0.16, 0.24), (0.38, 0.18, 0.38), bevel=0.01)
    if LOD == 0:
        for i in range(6):
            box(A + "darkMetal", (0.004, 0.12, 0.2), (0.25 + i * 0.05, 0.18, 0.38))
    pipe(A + "harness", [(0.3, 0.13, 0.3), (0.15, 0.13, 0.15), (0.15, 0.3, 0.12)], 0.015, bend=0.06)

    # Cable backshell, bolted bearing cover and motor terminal block.
    for sign in (-1, 1):
        cyl(A + "anodised", 0.072, 0.026, (0, cy, sign * 0.55), (math.pi / 2, 0, 0), seg=24)
        if not LOD:
            for j in range(6):
                a = j * TAU / 6
                cyl(A + "steel", 0.007, 0.009, (0.055 * math.cos(a), cy + 0.055 * math.sin(a), sign * 0.565),
                    (math.pi / 2, 0, 0), seg=6)
    box(A + "darkMetal", (0.22, 0.035, 0.13), (0.38, 0.27, 0.38))
    for j in range(detail(6, 3)):
        box(A + "aluminium", (0.012, 0.025, 0.12), (0.29 + j * 0.18 / detail(5, 2), 0.297, 0.38))
    cyl(A + "steel", 0.032, 0.07, (0.22, 0.145, 0.3), (0, 0, math.pi / 2), seg=12)



def wheel():
    """Reaction wheel (Honeywell HR16 class, r 0.21 m) on its base; axis +Y. Scaled for smaller wheels."""
    A = "adcs|"
    r = 0.21
    lathe(A + "anodised", [(0, 0), (r + 0.02, 0), (r + 0.02, 0.015), (r, 0.02), (r, 0.15), (r * 0.9, 0.17), (r * 0.45, 0.185), (0, 0.185)], seg=64)
    for i in range(detail(12, 6)):
        a = TAU * i / detail(12, 6)
        box(A + "darkMetal", (0.11, 0.026, 0.01), (math.cos(a) * r * 0.62, 0.179, math.sin(a) * r * 0.62), (0, -a, 0))
    cyl(A + "aluminium", r * 0.4, 0.04, (0, 0.2, 0), seg=32, bevel=0.004)
    bolts(A + "steel", r + 0.008, 12, 0.017)
    box(A + "gold", (0.08, 0.05, 0.05), (r + 0.03, 0.05, 0), bevel=0.004)

    # Hub retaining ring, split case joint and multi-pin connector.
    ring(A + "steel", 0.081, 0.065, 0.006, (0, 0.222, 0), seg=32)
    ring(A + "aluminium", 0.213, 0.209, 0.009, (0, 0.132, 0), seg=64)
    bolts(A + "steel", 0.073, 8, 0.227, r=0.004, h=0.004)
    box(A + "darkMetal", (0.006, 0.036, 0.04), (0.281, 0.05, 0))
    if not LOD:
        for i in range(3):
            for j in range(3):
                cyl(A + "gold", 0.002, 0.008, (0.286, 0.04 + i*0.01, (j-1)*0.01), (0, 0, math.pi/2), seg=8)



def laser():
    """Optical terminal (Tesat SCOT80 class) at 0.31 x 0.29 x 0.47 m (w, d, h); scaled to the catalogue size.
    Base on y=0, telescope along +Z."""
    L = "isl|"
    w, d, h = 0.31, 0.29, 0.47
    baseH = h * 0.35
    tr = min(w, d) * 0.27
    box(L + "whitePaint", (w, baseH, d), (0, baseH / 2, 0), bevel=0.006)
    # radiator fins on the back of the electronics base
    if LOD == 0:
        box(L + "aluminium", (w * 0.85, baseH * 0.75, 0.003), (0, baseH / 2, -d / 2 - 0.002))
        for i in range(7):
            box(L + "darkMetal", (w * 0.85, 0.004, 0.012), (0, baseH * (0.2 + i * 0.1), -d / 2 - 0.009))
    # azimuth turntable
    lathe(L + "aluminium", [(0, baseH), (min(w, d) * 0.34, baseH), (min(w, d) * 0.34, baseH + 0.015), (min(w, d) * 0.3, baseH + h * 0.12), (0, baseH + h * 0.12)], seg=48, smooth=False)
    bolts(L + "steel", min(w, d) * 0.31, 12, baseH + 0.017, r=0.004, h=0.004)
    # yoke arms with elevation motors
    ty = baseH + h * 0.12 + h * 0.25
    for s in (-1, 1):
        box(L + "aluminium", (0.022, h * 0.36, tr * 1.5), (s * (tr + 0.025), baseH + h * 0.12 + h * 0.17, 0), bevel=0.004)
        cyl(L + "darkMetal", 0.035, 0.03, (s * (tr + 0.05), ty, 0), (0, 0, math.pi / 2), seg=24, bevel=0.003)
    box(L + "aluminium", (2 * tr + 0.07, 0.02, tr * 1.5), (0, baseH + h * 0.12 + 0.01, 0), bevel=0.003)
    # telescope: MLI barrel, rings, sunshade, primary glow
    L0 = min(w, d) * 1.1
    cyl(L + "mli", tr, L0, (0, ty, 0), (math.pi / 2, 0, 0), seg=48)
    for zz in (-L0 / 2, -L0 / 6, L0 / 6, L0 / 2):
        torus(L + "aluminium", tr + 0.002, 0.004, (0, ty, zz), seg=48, minor=6)
    lathe(L + "darkMetal", [(tr * 1.04, 0), (tr * 1.15, tr * 1.2), (tr * 1.12, tr * 1.2), (tr * 1.01, 0.004)], (0, ty, L0 / 2 - 0.004), (math.pi / 2, 0, 0), seg=48)
    cyl(L + "laser", tr * 0.09, 0.002, (0, ty, L0 / 2 + 0.004), (math.pi / 2, 0, 0), seg=32)
    cyl(L + "glass", tr * 0.92, 0.003, (0, ty, L0 / 2 + 0.002), (math.pi / 2, 0, 0), seg=48)
    # cable to the base
    pipe(L + "harness", [(tr + 0.05, ty - 0.03, -0.03), (tr + 0.07, baseH + 0.02, -0.05), (w / 2 - 0.03, baseH - 0.01, -0.06)], 0.006, bend=0.02)

    # Aperture stop, anti-stray-light vanes and an encoder cap at each trunnion.
    for j in range(detail(3, 1)):
        ring(L + "darkMetal", tr*(1.07+j*0.032), tr*(0.94+j*0.03), 0.002,
             (0, ty, L0/2 + 0.019 + j*0.026), (math.pi/2, 0, 0), seg=40)
    for sign in (-1, 1):
        cyl(L + "steel", 0.024, 0.009, (sign*(tr+0.067), ty, 0), (0, 0, math.pi/2), seg=16)
        cyl(L + "darkMetal", 0.025, 0.02, (sign*(tr+0.008), ty, 0), (0, 0, math.pi/2), seg=16)
    box(L + "anodised", (0.235, 0.065, 0.006), (0, 0.08, d/2))
    for i in (-1, 0, 1):
        cyl(L + "steel", 0.02, 0.018, (i*0.068, 0.08, d/2+0.01), (math.pi/2,0,0), seg=12)
        cyl(L + "darkMetal", 0.014, 0.004, (i*0.068, 0.08, d/2+0.02), (math.pi/2,0,0), seg=12)



def battery():
    """ISS Li-ion battery ORU, 0.94 x 0.53 x 1.04 m, centred, front face +Z (the site scales the depth)."""
    B = "battery|"
    w, h, d = 0.94, 0.53, 1.04
    box(B + "batteryCase", (w, h, d), bevel=0.02)
    # stiffening ribs on top and sides
    for i in range(detail(5, 3)):
        z = (i / (detail(5, 3) - 1) - 0.5) * d * 0.85
        box(B + "batteryCase", (w * 1.01, 0.02, 0.03), (0, h / 2 + 0.008, z), bevel=0.004)
        for s in (-1, 1):
            box(B + "batteryCase", (0.02, h * 0.9, 0.03), (s * (w / 2 + 0.008), 0, z), bevel=0.004)
    # front: silver MLI cover, handles, captive fasteners, label
    box(B + "mliSilver", (w * 0.92, h * 0.84, 0.012), (0, 0, d / 2 + 0.006), bevel=0.003)
    for s in (-1, 1):
        x = s * w * 0.3
        pipe(B + "steel", [(x, h * 0.28, d / 2), (x, h * 0.28, d / 2 + 0.07), (x, -h * 0.28, d / 2 + 0.07), (x, -h * 0.28, d / 2)], 0.012, bend=0.03)
        if LOD == 0:
            for yy in (-1, 1):
                cyl(B + "steel", 0.016, 0.02, (s * w * 0.42, yy * h * 0.36, d / 2 + 0.012), (math.pi / 2, 0, 0), seg=12)
    box(B + "whitePaint", (0.16, 0.06, 0.004), (0, h * 0.3, d / 2 + 0.014))
    # connectors and mounting fittings
    box(B + "gold", (0.14, 0.05, 0.06), (0, h / 2 + 0.025, -d * 0.3), bevel=0.004)
    cyl(B + "steel", 0.025, 0.05, (-0.12, h / 2 + 0.03, -d * 0.3), seg=16)
    cyl(B + "steel", 0.025, 0.05, (0.12, h / 2 + 0.03, -d * 0.3), seg=16)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(B + "steel", (0.07, 0.04, 0.07), (sx * (w / 2 - 0.05), -h / 2 - 0.015, sz * (d / 2 - 0.05)), bevel=0.004)

    # Replaceable unit guide rails, hold-downs and polarized front connectors.
    for sign in (-1, 1):
        box(B + "aluminium", (0.046, 0.028, d*0.92), (sign*0.42, -0.278, 0))
        box(B + "anodised", (0.13, 0.105, 0.012), (sign*0.084, -0.105, 0.536))
        for mat, radius, z in (("steel", 0.041, 0.548), ("darkMetal", 0.032, 0.562), ("gold", 0.018, 0.566)):
            cyl(B + mat, radius, 0.022, (sign*0.084,-0.105,z), (math.pi/2,0,0), seg=16)
        for y in (-0.15,0.15):
            box(B + "anodised", (0.062,0.05,0.024), (sign*0.282,y,0.54))
    if not LOD:
        for i in range(15):
            box(B + "darkMetal", (0.002+(i%3)*0.001,0.028,0.001), (-0.066+i*0.009,0.16,d/2+0.0183))



def sada():
    """Solar array drive along +Z (r 0.22 m): flanged housing, slip-ring drum, output shaft."""
    S = "solar|"
    R = (math.pi / 2, 0, 0)
    lathe(S + "aluminium", [(0.08, -0.17), (0.22, -0.17), (0.22, -0.13), (0.2, -0.12), (0.2, 0.12), (0.22, 0.13), (0.22, 0.17), (0.08, 0.17)], rot=R, seg=64, smooth=False)
    for i in range(detail(16, 8)):
        a = TAU * i / detail(16, 8)
        box(S + "aluminium", (0.03, 0.01, 0.22), (math.cos(a) * 0.205, math.sin(a) * 0.205, 0), (0, 0, a))
    bolts(S + "steel", 0.2, 16, -0.172, axis_rot=R)
    bolts(S + "steel", 0.2, 16, 0.172, axis_rot=R)
    cyl(S + "darkMetal", 0.132, 0.42, rot=R, seg=48)
    cyl(S + "steel", 0.06, 0.5, rot=R, seg=24)
    box(S + "gold", (0.1, 0.06, 0.12), (0, 0.24, -0.05), bevel=0.005)
    pipe(S + "harness", [(0, 0.27, -0.08), (0, 0.27, -0.2), (0, 0.15, -0.26)], 0.018, bend=0.05)

    # Segmented slip rings and drive motor housing.
    for sign in (-1,1):
        ring(S + "gold", 0.121, 0.096, 0.008, (0,0,sign*0.212), R, seg=32)
        ring(S + "steel", 0.089, 0.061, 0.016, (0,0,sign*0.218), R, seg=32)
    box(S + "anodised", (0.135,0.055,0.18), (0,-0.212,0))
    cyl(S + "darkMetal", 0.048, 0.225, (0,-0.24,0), R, seg=20)
    if not LOD:
        for z in (-0.081,-0.04,0,0.04,0.081):
            cyl(S + "steel", 0.054, 0.009, (0,-0.24,z), R, seg=20)



def pump():
    """Pump package: two pumps, an accumulator and valves on a cold plate (1.1 x 0.8 m)."""
    T = "thermal_loop|"
    box(T + "whitePaint", (1.1, 0.12, 0.8), bevel=0.01)
    for px, pz in ((-0.3, 0.0), (0.3, 0.18)):
        # pump body along X: motor with fins, flanged volute
        lathe(T + "aluminium", [(0, -0.22), (0.1, -0.22), (0.12, -0.2), (0.12, 0.05), (0.14, 0.06), (0.14, 0.12), (0.11, 0.2), (0, 0.22)],
              (px, 0.16, pz), (0, 0, math.pi / 2), seg=40)
        if LOD == 0:
            for k in range(7):
                torus(T + "aluminium", 0.12, 0.008, (px - 0.17 + k * 0.03, 0.16, pz), (0, math.pi / 2, 0), seg=32, minor=6)
        for s in (-1, 1):
            box(T + "aluminium", (0.06, 0.06, 0.2), (px + s * 0.12, 0.07, pz), bevel=0.005)
    # accumulator: capsule tank with a gas fitting
    cyl(T + "steel", 0.16, 0.26, (0.25, 0.32, -0.2), seg=40)
    sphere(T + "steel", 0.16, (0.25, 0.45, -0.2), (1, 0.6, 1), seg=40)
    sphere(T + "steel", 0.16, (0.25, 0.19, -0.2), (1, 0.6, 1), seg=40)
    cyl(T + "gold", 0.02, 0.06, (0.25, 0.57, -0.2), seg=12)
    # coolant lines between the pumps, the accumulator and the outlet, with valves
    pipe(T + "coldBlue", [(-0.52, 0.16, 0.0), (-0.75, 0.16, 0.0)], 0.03)
    pipe(T + "coldBlue", [(-0.08, 0.16, 0.0), (0.0, 0.16, 0.0), (0.0, 0.16, 0.18), (0.08, 0.16, 0.18)], 0.03, bend=0.06)
    pipe(T + "hotRed", [(0.52, 0.16, 0.18), (0.62, 0.16, 0.18), (0.62, 0.16, -0.3), (0.75, 0.16, -0.3)], 0.03, bend=0.06)
    pipe(T + "steel", [(0.25, 0.19, -0.2), (0.25, 0.16, -0.05), (0.25, 0.16, 0.0), (0.0, 0.16, 0.0)], 0.012, bend=0.04)
    for vx, vz in ((-0.65, 0.0), (0.62, -0.12)):
        cyl(T + "anodised", 0.045, 0.1, (vx, 0.16, vz), seg=20, bevel=0.004)
        cyl(T + "darkMetal", 0.02, 0.06, (vx, 0.24, vz), seg=12)

    # Supply and return quick disconnects, outlet collars and tank saddles.
    for sign,z,colour in ((-1,0,"coldBlue"),(1,-0.3,"hotRed")):
        for x,radius,look in ((0.70,0.048,"steel"),(0.722,0.05,colour),(0.745,0.046,"anodised")):
            cyl(T+look, radius, 0.023, (sign*x,0.16,z), (0,0,math.pi/2), seg=12)
        box(T+"aluminium",(0.04,0.26,0.07),(0.25+sign*0.157,0.19,-0.2))
    ring(T+"anodised",0.166,0.158,0.026,(0.25,0.31,-0.2),seg=32)



def dish():
    """Ka-band dish (0.9 m) on a two-axis gimbal, pointing -Y (nadir). Origin at the mast root."""
    D = "downlink|"
    d = 0.9
    R, f = d / 2, d * 0.4
    y0 = -0.5 - d * 0.18
    cyl(D + "aluminium", 0.04, 0.42, (0, -0.21, 0), seg=20)
    box(D + "anodised", (0.16, 0.08, 0.16), (0, -0.02, 0), bevel=0.006)
    # gimbal: two motors on crossed axes
    cyl(D + "darkMetal", 0.06, 0.12, (0, -0.46, 0), (0, 0, math.pi / 2), seg=24, bevel=0.004)
    cyl(D + "darkMetal", 0.05, 0.1, (0, -0.42, 0), (math.pi / 2, 0, 0), seg=24, bevel=0.004)
    # reflector: paraboloid shell with a rolled rim, opening toward -Y
    n = detail(20, 10)
    prof = [((i / n) * R, -((i / n) * R) ** 2 / (4 * f)) for i in range(n + 1)]
    back = [(r, y + 0.012) for r, y in reversed(prof)]
    lathe(D + "whitePaint", prof + back, (0, y0, 0), seg=64)
    torus(D + "whitePaint", R, 0.012, (0, y0 - R * R / (4 * f) + 0.006, 0), (math.pi / 2, 0, 0), seg=64, minor=8)
    # back ribs and hub
    for i in range(detail(8, 4)):
        a = TAU * i / detail(8, 4)
        # Follow the paraboloid rather than leaving straight stiffeners above the dish.
        points = [(math.cos(a)*x, y0 - x*x/(4*f) + 0.015, math.sin(a)*x) for x in (0.05,0.17,0.30,0.435)]
        for start,end in zip(points,points[1:]):
            rod(D + "aluminium", start, end, 0.012, seg=8)
    cyl(D + "aluminium", 0.08, 0.06, (0, y0 + 0.03, 0), seg=24)
    # feed on three struts at the focus
    fy = y0 - f
    for i in range(3):
        a = TAU * i / 3
        rod(D + "aluminium", (math.cos(a) * R * 0.9, y0 - (R * 0.9) ** 2 / (4 * f), math.sin(a) * R * 0.9), (math.cos(a) * 0.03, fy + 0.02, math.sin(a) * 0.03), 0.008)
    cyl(D + "gold", 0.04, 0.1, (0, fy + 0.02, 0), r2=0.02, seg=24)
    cyl(D + "darkMetal", 0.042, 0.01, (0, fy - 0.03, 0), seg=24)

    # Neck bridges the two-axis gimbal and reflector hub.
    cyl(D+"anodised",0.042,0.135,(0,-0.552,0),seg=24)
    ring(D+"steel",0.095,0.06,0.02,(0,y0+0.046,0),seg=32)
    bolts(D+"steel",0.076,8,y0+0.06)
    pipe(D+"harness",[(0.055,-0.04,0),(0.055,-0.36,0),(0.092,-0.48,0),(0.06,y0+0.05,0)],0.009,seg=6)



def gputray():
    """1U compute tray slid out, lid off (NVL72 class): 4 GPU packages under cold plates, 2 CPUs,
    coolant lines to quick disconnects at the rear. Origin at the tray centre; front faces +Z."""
    C, H, T = "compute|", "host|", "thermal_loop|"
    U = 0.04445
    w, dep = 0.537, 0.95
    floor = -U * 0.45
    box(C + "aluminium", (w, 0.004, dep), (0, floor, 0))
    for s in (-1, 1):
        box(C + "aluminium", (0.003, U * 0.85, dep), (s * (w / 2 - 0.0015), floor + U * 0.42, 0))
    box(C + "trayCompute", (w, U * 0.94, 0.012), (0, 0, dep / 2))
    for s in (-1, 1):
        pipe(C + "steel", [(s * 0.2, 0.01, dep / 2 + 0.006), (s * 0.2, 0.01, dep / 2 + 0.04), (s * 0.24, 0.01, dep / 2 + 0.04), (s * 0.24, 0.01, dep / 2 + 0.006)], 0.004, bend=0.01)
    pcb_y = floor + 0.004
    box(C + "pcb", (w - 0.04, 0.003, 0.62), (0, pcb_y, 0.05))
    xs = [-0.17, -0.05, 0.07, 0.19]
    for x in xs:
        z = 0.18
        box(C + "carbon", (0.115, 0.004, 0.1), (x, pcb_y + 0.003, z))
        box(C + "copper", (0.11, 0.02, 0.092), (x, pcb_y + 0.015, z), bevel=0.002)
        box(C + "aluminium", (0.11, 0.004, 0.055), (x, pcb_y + 0.027, z), bevel=0.001)
        for sx in (-1, 1):
            for sz in (-1, 1):
                if LOD == 0:
                    cyl(C + "steel", 0.004, 0.006, (x + sx * 0.048, pcb_y + 0.028, z + sz * 0.04), seg=6)
        # barbs for the cold-plate loop
        cyl(T + "steel", 0.006, 0.014, (x - 0.03, pcb_y + 0.02, z - 0.05), (math.pi / 2, 0, 0), seg=12)
        cyl(T + "steel", 0.006, 0.014, (x + 0.03, pcb_y + 0.02, z - 0.05), (math.pi / 2, 0, 0), seg=12)
        pipe(T + "coldBlue", [(x - 0.03, pcb_y + 0.02, z - 0.055), (x - 0.03, pcb_y + 0.02, -0.3), (-0.2, pcb_y + 0.02, -0.42)], 0.005, bend=0.03)
        pipe(T + "hotRed", [(x + 0.03, pcb_y + 0.025, z - 0.055), (x + 0.03, pcb_y + 0.025, -0.28), (0.2, pcb_y + 0.025, -0.42)], 0.005, bend=0.03)
        # LPDDR / HBM side modules
        if LOD == 0:
            for sx in (-1, 1):
                box(C + "darkMetal", (0.008, 0.003, 0.07), (x + sx * 0.062, pcb_y + 0.003, z))
    for x in (-0.11, 0.13):
        box(H + "carbon", (0.08, 0.004, 0.08), (x, pcb_y + 0.003, -0.06))
        box(H + "copper", (0.075, 0.016, 0.075), (x, pcb_y + 0.012, -0.06), bevel=0.002)
        box(H + "darkMetal", (0.05, 0.003, 0.02), (x, pcb_y + 0.003, -0.13))
    # NVLink and power connectors along the rear edge, busbar clip
    for i in range(detail(8, 4)):
        box(H + "darkMetal", (0.04, 0.02, 0.018), (-0.22 + i * 0.063 * (8 / detail(8, 4)) * 0.85, pcb_y + 0.012, -0.47), bevel=0.001)
    box("pmad|copper", (0.06, 0.02, 0.03), (0.0, pcb_y + 0.012, -0.455), bevel=0.002)
    # quick disconnects
    for x, m in ((-0.2, "coldBlue"), (0.2, "hotRed")):
        cyl(T + "steel", 0.012, 0.04, (x, pcb_y + 0.022, -0.44), (math.pi / 2, 0, 0), seg=16, bevel=0.002)
        torus(T + m, 0.013, 0.003, (x, pcb_y + 0.022, -0.43), seg=16, minor=6)

    # Rear manifold supports, board spacers, power stages and connector retaining nuts.
    for sign in (-1, 1):
        box(C+"aluminium",(0.047,0.008,0.082),(sign*0.20,-0.015,-0.421))
        cyl(T+"steel",0.016,0.01,(sign*0.20,pcb_y+0.022,-0.458),(math.pi/2,0,0),seg=6)
        for z in (-0.23,0.33):
            cyl(C+"steel",0.006,0.012,(sign*0.235,-0.012,z),seg=6)
    if not LOD:
        for i in range(16):
            x = -0.215+i*0.029
            box(C+"darkMetal",(0.021,0.008,0.028),(x,pcb_y+0.005,0.284))
            for z in (0.258,0.31):
                cyl(C+"aluminium",0.005,0.012,(x,pcb_y+0.007,z),seg=8)



def astronaut():
    """EMU spacesuit, 1.8 m, for scale. Same frame as before: chest near y=0, head at ~0.72, feet at ~-1."""
    S, SS, V, J, B, G, St, Pn = "_|suit", "_|suitSoft", "_|visor", "_|joint", "_|boot", "_|glove", "_|stripe", "_|panel"
    # hard upper torso and soft lower torso
    sphere(S, 0.26, (0, 0.2, 0), (1, 1.05, 0.8), seg=40)
    cyl(SS, 0.2, 0.36, (0, -0.12, 0), r2=0.19, seg=32)
    torus(J, 0.2, 0.02, (0, -0.3, 0), (math.pi / 2, 0, 0), seg=40, minor=8)
    cyl(SS, 0.2, 0.14, (0, -0.38, 0), r2=0.21, seg=32)
    # display and control module on the chest
    box(Pn, (0.24, 0.1, 0.09), (0, 0.06, 0.24), bevel=0.012)
    for i in range(detail(4, 0)):
        cyl(J, 0.012, 0.02, (-0.075 + i * 0.05, 0.06, 0.29), (math.pi / 2, 0, 0), seg=10)
    # backpack (PLSS)
    box(S, (0.48, 0.62, 0.2), (0, 0.15, -0.3), bevel=0.04)
    box(Pn, (0.3, 0.06, 0.06), (0, 0.48, -0.28), bevel=0.01)
    # helmet: neck ring, shell, gold visor and lamps
    torus(J, 0.13, 0.025, (0, 0.5, 0.02), (math.pi / 2, 0, 0), seg=40, minor=8)
    sphere(S, 0.165, (0, 0.67, 0.02), seg=40)
    sphere(V, 0.15, (0, 0.67, 0.07), (1, 1, 0.9), seg=40)
    for s in (-1, 1):
        box(Pn, (0.05, 0.05, 0.06), (s * 0.15, 0.74, 0.03), bevel=0.01)
    # Visor rim, chest module support, suit service hoses and cuff locking bands.
    torus(J,0.133,0.009,(0,0.67,0.13),seg=32,minor=6)
    box(SS,(0.22,0.12,0.075),(0,0.06,0.177))
    for sign in (-1,1):
        cyl(J,0.037,0.055,(sign*0.105,-0.14,0.18),(math.pi/2,0,0),seg=12)
        if not LOD:
            pipe(SS,[(sign*0.105,-0.14,0.19),(sign*0.16,-0.22,0.26),
                     (sign*0.28,-0.24,0.02),(sign*0.24,-0.1,-0.24),(sign*0.21,0,-0.27)],0.017,seg=6)
    # arms (shoulder bearing, upper arm, elbow, forearm, wrist ring, glove)
    for s in (-1, 1):
        sh = Vector((s * 0.3, 0.3, 0))
        el = Vector((s * 0.4, -0.02, 0.08))
        wr = Vector((s * 0.42, -0.3, 0.2))
        torus(J, 0.1, 0.02, tuple(sh + Vector((-s * 0.02, 0, 0))), (0, math.pi / 2, 0), seg=32, minor=8)
        rod(SS, tuple(sh), tuple(el), 0.075, seg=24)
        sphere(SS, 0.074, tuple(el), seg=24)
        rod(SS, tuple(el), tuple(wr), 0.066, seg=24)
        torus(J, 0.07, 0.015, tuple(wr), (0.6, 0, s * 0.1), seg=24, minor=6)
        cyl(J,0.07,0.038,tuple(wr),(0,0,sign*0.12),seg=12)
        sphere(G,0.032,tuple(wr + Vector((-sign*0.046,-0.04,0.053))),seg=12)
        sphere(G, 0.06, tuple(wr + Vector((s * 0.005, -0.06, 0.02))), (0.8, 1.2, 0.6), seg=20)
    # legs (hip, thigh with red stripe on the commander's suit, knee, shin, boot)
    for s in (-1, 1):
        hip = Vector((s * 0.11, -0.42, 0))
        kn = Vector((s * 0.13, -0.78, 0.04))
        an = Vector((s * 0.13, -1.12, 0.0))
        rod(SS, tuple(hip), tuple(kn), 0.1, seg=20)
        sphere(SS, 0.098, tuple(kn), seg=20)
        rod(SS, tuple(kn), tuple(an), 0.085, seg=20)
        torus(St, 0.101, 0.012, tuple(hip.lerp(kn, 0.45)), (math.pi / 2, 0, 0), seg=24, minor=6)
        box(J,(0.132,0.025,0.268),tuple(an + Vector((0,-0.1,0.05))))
        box(B, (0.13, 0.11, 0.27), tuple(an + Vector((0, -0.04, 0.05))), bevel=0.03)


PARTS = {"hall": hall, "cmg": cmg, "wheel": wheel, "laser": laser, "battery": battery, "sada": sada,
         "pump": pump, "dish": dish, "gputray": gputray, "astronaut": astronaut}


def main():
    names = sys.argv[1:] or list(PARTS)
    if set(names) - PARTS.keys():
        raise SystemExit("Available parts: " + ", ".join(PARTS))
    global LOD
    for name in names:
        for lod in (0, 1):
            LOD = lod
            reset()
            filename = f"{name}.lod{lod}.blend"
            source = os.path.join(os.path.dirname(OUT), "overrides", filename)
            if os.path.isfile(source):
                print("Using Blender override:", source)
                bpy.ops.wm.open_mainfile(filepath=source, load_ui=False, use_scripts=False)
                bpy.ops.object.select_all(action="DESELECT")
                for obj in bpy.context.scene.objects:
                    if obj.type == "MESH":
                        obj.select_set(True)
                        bpy.context.view_layer.objects.active = obj
                bpy.ops.object.convert(target="MESH")
            else:
                PARTS[name]()
                if os.environ.get("BLEND_TEMPLATES"):
                    os.makedirs(OUT, exist_ok=True)
                    bpy.context.preferences.filepaths.save_version = 0
                    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, filename), copy=True)
            export(name)


if __name__ == "__main__":
    main()
