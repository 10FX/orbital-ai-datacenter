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
    "graphite": ((0.034, 0.045, 0.064), 0.36, 0.47),
    "satin": ((0.69, 0.73, 0.78), 0.52, 0.4),
    "opticalWindow": ((0.16, 0.78, 0.89), 0.32, 0.1),
    "opticalLabel": ((0.96, 0.81, 0.17), 0.08, 0.6),
    "glass": ((0.025, 0.06, 0.12), 0.65, 0.12),
    "coldBlue": ((0.25, 0.52, 0.85), 0.3, 0.45), "hotRed": ((0.83, 0.33, 0.24), 0.3, 0.45),
    "hoseGrey": ((0.48, 0.5, 0.54), 0.2, 0.7), "harness": ((0.16, 0.17, 0.18), 0.1, 0.8),
    "harnessOrange": ((0.85, 0.48, 0.17), 0.1, 0.7), "batteryCase": ((0.35, 0.38, 0.43), 0.55, 0.5),
    "mli": ((0.85, 0.66, 0.3), 0.9, 0.35), "mliSilver": ((0.79, 0.82, 0.86), 0.95, 0.3),
    "trayCompute": ((0.3, 0.32, 0.36), 0.6, 0.45),
    "ledBlue": ((0.1, 0.5, 1), 0, 1), "ledGreen": ((0.1, 1, 0.4), 0, 1),
}
# Materials kept as they are in the GLB (parts drawn outside a budget line, like the astronaut).
OWN = {
    "seal": ((0.012, 0.02, 0.035), 0.23, 0.37), "blue": ((0.025, 0.29, 0.69), 0.22, 0.36),
    "suit": ((0.83, 0.84, 0.82), 0.0, 0.8), "suitSoft": ((0.63, 0.65, 0.63), 0.0, 0.9),
    "visor": ((0.77, 0.36, 0.055), 0.77, 0.16), "stripe": ((0.61, 0.021, 0.012), 0.0, 0.7),
    "joint": ((0.6, 0.62, 0.66), 0.8, 0.35), "boot": ((0.42, 0.46, 0.49), 0.0, 0.85),
    "glove": ((0.74, 0.76, 0.75), 0.0, 0.85), "panel": ((0.057, 0.073, 0.095), 0.4, 0.5),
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
    k, look = name.split("|")[:2]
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
        # Blender joins UV layers by name. The lathed window and the label
        # start with different names, but both must survive in TEXCOORD_0.
        if name == "laser" and o.data.uv_layers.active:
            o.data.uv_layers.active.name = "UVMap"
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
        # Keep broad machined faces flat next to small chamfers.
        f.smooth = not (name == "laser" and len(f.verts) >= 4 and f.calc_area() > .001)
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
    # Central insert and graphite pole covers, with a bright ceramic channel.
    ring(P+"graphite",.172,.129,.004,(0,.003,0),seg=56)
    ring(P+"graphite",.066,.018,.004,(0,.005,0),seg=40)
    cyl(P+"ceramic",.013,.014,(0,.012,0),seg=20)
    cyl(P+"darkMetal",.007,.003,(0,.02,0),seg=16)
    # Segmented thermal wrap, with the coil rails visible through its breaks.
    for j in range(12):
        if j in (0,3,6,9):
            continue
        a=j*TAU/12
        box(P+"gold",(.005,.092,.087),(.18*math.cos(a),-.074,.18*math.sin(a)),(0,-a,0),bevel=.001)
        if not LOD:
            for s in (-1,1):
                box(P+"anodised",(.007,.005,.089),(.181*math.cos(a),-.074+.039*s,.181*math.sin(a)),(0,-a,0))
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
    bolts(P + "steel", 0.15, 12, 0.007, offset=0.13)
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
        ring(P + "anodised", 0.16, 0.157, 0.001, (0, 0.0053, 0), seg=64)
        bolts(P + "steel", 0.051, 6, 0.005, r=0.003, h=0.003)
        box(P + "steel", (0.075, 0.014, 0.024), (0.203, -0.071, 0))



def cmg():
    """Control moment gyroscope (ISS class): base, pedestal, gimbal ring, rotor housing. Axis +Y."""
    A = "adcs|"
    box(A + "graphite", (1.25, 0.1, 1.25), (0, 0.05, 0), bevel=0.012)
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
    # Split support arms and protected wiring alongside the gimbal.
    for side in (-1,1):
        for end in (-1,1):
            rod(A+"satin",(side*.47,.11,end*.46),(side*.075,cy-.12,end*.48),.032)
            box(A+"anodised",(.128,.06,.10),(side*.47,.12,end*.46))
        cyl(A+"gold",.128,.032,(0,cy,side*.463),(math.pi/2,0,0),seg=28)
        ring(A+"satin",.133,.08,.026,(0,cy,side*.52),(math.pi/2,0,0),seg=28)
        if not LOD:
            pipe(A+"harness",[(.32,.236,.38),(.175,.22,side*.43),(.10,.55,side*.48),
                              (.09,cy,side*.47)],.012,bend=.07)
    # rotor housing: squashed sphere with an equatorial flange and bolt ring, spin-motor caps
    sphere(A + "graphite", 0.4, (0, cy, 0), (1, 0.72, 1), seg=48)
    for side in (-1,1):
        ring(A+"satin",.406,.374,.026,(0,cy+side*.033,0),seg=48)
        ring(A+"gold",.315,.286,.018,(0,cy+side*.195,0),seg=40)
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
    # Sealed pancake case on four outboard lugs, with machined lid and a
    # recessed central bearing cap. The same envelope is used by small wheels.
    cyl(A+"anodised",.211,.154,(0,.092,0),seg=48)
    cyl(A+"satin",.217,.019,(0,.013,0),seg=56)
    for i in range(4):
        a = (i+.5)*TAU/4
        x,z=.16*math.cos(a),.16*math.sin(a)
        box(A+"aluminium",(.13,.027,.09),(x,.0135,z),(0,-a,0),bevel=.006)
        cyl(A+"darkMetal",.013,.006,(x*1.24,.029,z*1.24),seg=12)
        cyl(A+"steel",.008,.009,(x*1.24,.032,z*1.24),seg=6)
    for y in (.05,.105,.15):
        ring(A+"steel",.216,.207,.007,(0,y,0),seg=48)
    lathe(A+"satin",[(0,.16),(.217,.16),(.217,.177),(.205,.186),(.091,.186),
                      (.078,.193),(0,.193)],seg=56,smooth=False)
    ring(A+"steel",.201,.196,.002,(0,.187,0),seg=48)
    ring(A+"aluminium",.135,.131,.002,(0,.187,0),seg=48)
    cyl(A+"aluminium",.081,.031,(0,.207,0),seg=36)
    cyl(A+"gold",.034,.006,(0,.224,0),seg=28)
    cyl(A+"darkMetal",.016,.005,(0,.228,0),seg=24)
    bolts(A+"darkMetal",.187,16,.189,r=.004,h=.005,offset=.13)
    box(A+"aluminium",(.084,.073,.118),(.236,.057,0),bevel=.004)
    box(A+"gold",(.012,.049,.067),(.274,.05,0))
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
    """Compact two-axis optical head. Y is up, the optical axis is +Z.
    All dimensions below are in metres, relative to the installation plate."""
    horizontal = (0, 0, math.pi / 2)
    forward = (math.pi / 2, 0, 0)
    axis = 0.235

    def finish(look, joint=""):
        return "isl|" + look + ("|" + joint if joint else "")

    def cut_plate(mat, path, z, thickness, lateral=False, bevel=0):
        """Extrude a machined outline in XY, or ZY for the bearing cheeks."""
        n = len(path)
        coords = [(v, y, x) if lateral else (x, y, v)
                  for v in (z - thickness / 2, z + thickness / 2) for x, y in path]
        faces = [list(reversed(range(n))), list(range(n, 2 * n))]
        faces += [(i, (i+1) % n, (i+1) % n + n, i+n) for i in range(n)]
        me = bpy.data.meshes.new("plate")
        me.from_pydata(coords, [], faces)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new("plate", me)
        bpy.context.collection.objects.link(o)
        return place(o, mat, bevel=bevel, bevel_segs=1)

    def face_uv(o, x, y, w, h):
        uv = o.data.uv_layers.active or o.data.uv_layers.new()
        for loop in o.data.loops:
            p = o.data.vertices[loop.vertex_index].co
            # Export converts V to glTF convention. Our CanvasTexture flips it
            # again on upload, so store top-down V on these two front faces.
            uv.data[loop.index].uv = (0.5+(p.x-x)/w, 0.5-(p.y-y)/h)

    silver, metal, dark = [finish(k) for k in ("satin", "aluminium", "darkMetal")]
    # Stationary pedestal, mounting feet and the two tangential harness sockets.
    lathe(metal, [(0,0),(.106,0),(.106,.007),(.101,.009),(.101,.039),(.097,.044),
                  (.092,.044),(.092,.049),(0,.049)], seg=56, smooth=False)
    cyl(dark, .088, .009, (0,.052,0), seg=48)
    ring(silver, .097,.092,.004,(0,.044,0),seg=56)
    bolts(dark,.094,16,.0465,r=.0021,h=.002)
    for i in range(4):
        a = (1.085, math.pi-1.085, math.pi+1.085, TAU-1.085)[i]
        x, z = math.sin(a), math.cos(a)
        box(silver,(.033,.013,.046),(.108*x,.0065,.108*z),(0,a,0),bevel=.0015)
        cyl(dark,.0046,.005,(.119*x,.014,.119*z),seg=8)
        if not LOD:
            box(metal,(.004,.036,.009),(.105*x,.023,.105*z),(-.32,a,0))
    for j in (0,-1,1):
        a = j*.695
        def port(x,y,z):
            return (x*math.cos(a)+z*math.sin(a), y, z*math.cos(a)-x*math.sin(a))
        width = .052 if not j else .038
        box(silver,(width+.012,.033,.011),port(0,.023,.099),(0,a,0),bevel=.001)
        box(dark,(width,.018,.005),port(0,.023,.106),(0,a,0))
        box(finish("gold"),(width-.007,.013,.004),port(0,.023,.109),(0,a,0))
        if not LOD:
            box(dark,(width-.011,.008,.001),port(0,.023,.111),(0,a,0))
            for side in (-1,1):
                cyl(metal,.003,.006,port(side*(width/2+.002),.023,.107),(math.pi/2,a,0),seg=6)
            for i in range(-4,5):
                box(finish("gold"),(.0013,.003,.001),port(i*.0028,.023,.1117),(0,a,0))

    silver, metal, dark = [finish(k,"azimuth") for k in ("satin","aluminium","darkMetal")]
    # Slewing ring and a rigid bridge, with air gaps under each trunnion.
    cyl(metal,.092,.014,(0,.063,0),seg=48)
    cyl(silver,.083,.012,(0,.075,0),seg=48)
    cut_plate(metal, [(-.129,.085),(-.115,.0795),(.10,.0795),(.113,.085),
                      (.113,.1025),(-.129,.1025)], 0, .12, bevel=.001)
    if not LOD:
        box(dark,(.078,.011,.002),(0,.091,.0605))
        for x in (-.046,.046):
            cyl(dark,.003,.003,(x,.091,.061),forward,seg=6)
    for s in (-1,1):
        inner = .098 if s==1 else .126
        outer = inner+.037
        # The forward edge is swept back above the bridge. The bearing cover
        # is a separate thin plate on the outside of each cheek.
        profile = [(-.073,.074),(.073,.074),(.073,.108),(.054,.135),(.048,.236),
                   (.041,.261),(.026,.277),(.012,.282),(-.018,.282),(-.039,.271),
                   (-.052,.252),(-.061,.168),(-.073,.142)]
        cut_plate(metal, profile, s*(inner+.016), .032, True, .0018)
        cut_plate(dark, profile, s*(outer-.0045), .001, True)
        cut_plate(silver, profile, s*(outer-.002), .004, True, .0007)
        cyl(dark,.039,.013,(s*(inner-.005),axis,0),horizontal,seg=36)
        cyl(metal,.026,.023,(s*(inner-.015),axis,0),horizontal,seg=32)
        cyl(metal,.028,.012,(s*(outer+.005),axis,0),horizontal,seg=32)
        cyl(silver,.019,.016,(s*(outer+.016),axis,0),horizontal,seg=32)
        cyl(metal,.012,.021,(s*(outer+.033),axis,0),horizontal,seg=24)
        if LOD:
            continue
        cyl(dark,.008,.001,(s*(outer+.044),axis,0),horizontal,seg=16)
        for k in range(8):
            a=TAU*k/8
            cyl(dark,.002,.003,(s*(outer+.012),axis+.023*math.sin(a),.023*math.cos(a)),horizontal,seg=6)
        for z,y in [(-.064,.083),(-.065,.127),(-.053,.17),(-.049,.21),(-.045,.244),
                    (-.032,.267),(0,.277),(.026,.269),(.042,.246),(.044,.211),
                    (.047,.169),(.05,.138),(.064,.105),(.064,.083),(0,.081),(0,.153)]:
            cyl(dark,.0025,.002,(s*(outer+.0006),y,z),horizontal,seg=6)
        for k in range(4):
            box(dark,(.003,.029,.002),(s*(inner+.005+k*.006),.231,.048),(-.06,0,0))
        for z in (-.033,.033):
            cyl(dark,.003,.002,(s*.091,.103,z),seg=6)
        for y in (.081,.102,.136,.167,.198,.228):
            z=.073 if y<.11 else .054-(y-.135)*.06
            cyl(dark,.0023,.003,(s*(outer-.004),y,z),forward,seg=6)

    # Central cover stays inside the swing envelope at both pitch stops.
    box(metal,(.14,.015,.057),(0,.109,0),bevel=.001)
    box(dark,(.082,.012,.029),(0,.121,0))
    if not LOD:
        for x in (-.062,.062):
            for z in (-.02,.02):
                cyl(dark,.002,.003,(x,.117,z),seg=6)

    silver, metal, dark = [finish(k,"elevation") for k in ("satin","aluminium","darkMetal")]
    # Sealed head, offset electronics bay on the left of the optical axis.
    profile = [(x,axis+y) for x,y in [
        (-.11,-.04),(-.083,-.072),(.046,-.072),(.077,-.041),(.077,.043),
        (.046,.076),(-.017,.076),(-.059,.047),(-.098,.047),(-.11,.033)]]
    cut_plate(silver,profile,.006,.211,bevel=.002)
    cut_plate(metal,profile,-.104,.009,bevel=.001)
    cut_plate(dark,profile,.112,.001)
    cut_plate(metal,profile,.116,.007,bevel=.001)
    for s in (-1,1):
        x=.077 if s==1 else .11
        cyl(metal,.029,.008,(s*x,axis,0),horizontal,seg=28)
        box(metal,(.002,.036,.049),(s*(x+.0006),axis-.017,.062))
        if not LOD:
            for z in (-.085,-.05,.04,.087):
                for offset in (-.032,.032):
                    cyl(dark,.0025,.003,(s*(x+.001),axis+offset,z),horizontal,seg=6)
            for z in (-.085,-.034,.017,.068,.098):
                cyl(metal,.0027,.002,(s*.011,axis+.076,z),seg=8)
    # Blackened knife edge, stepped locking collar and shallow coated window.
    lathe(dark,[(.054,.118),(.064,.118),(.064,.122),(.062,.124),
                (.058,.124),(.056,.122),(.054,.122)],(0,axis,0),forward,seg=72,smooth=False)
    window = lathe(finish("opticalWindow","elevation"),
                   [(0,.1235),(.016,.1233),(.032,.1227),(.044,.122),(.056,.1208),
                    (.056,.1201),(0,.1201)], (0,axis,0),forward,seg=72)
    face_uv(window,0,axis,.114,.114)
    if not LOD:
        for i in range(12):
            a=(i+.5)*TAU/12
            x,y=.0665*math.cos(a),axis+.0665*math.sin(a)
            cyl(dark,.0035,.003,(x,y,.120),forward,seg=8)
            cyl(metal,.0017,.001,(x,y,.122),forward,seg=6)
        for x,y in [(-.103,-.026),(-.103,.026),(-.078,.041),(-.056,.04),
                    (-.081,-.062),(-.05,-.065),(-.019,-.066),(.04,-.065),
                    (.07,-.038),(.07,.04),(.042,.069),(-.012,.07)]:
            cyl(dark,.0025,.002,(x,axis+y,.12),forward,seg=6)
        # Conductive ribs on the electronics bay, clear of the elevation bearings.
        for i in range(7):
            box(metal,(.003,.013,.121),(-.099+i*.0057,axis+.053,.005))
        for y in (-.036,-.02,0,.02,.036):
            box(dark,(.132,.003,.003),(-.017,axis+y,-.109))
    label = box(finish("opticalLabel","elevation"),(.04,.016,.0006),(-.085,axis+.002,.12))
    face_uv(label,-.085,axis+.002,.0401,.0161)


def battery():
    """ISS Li-ion battery ORU, 0.94 x 0.53 x 1.04 m, centred, front face +Z (the site scales the depth)."""
    B = "battery|"
    w, h, d = 0.94, 0.53, 1.04
    # The outer rows of the pack are visible between the two load plates.
    box(B + "batteryCase", (w-.32, h-.04, d-.02), bevel=.008)
    for s in (-1,1):
        box(B+"satin",(w,.045,d),(0,s*.2425,0),bevel=.004)
        box(B+"anodised",(w-.018,.412,.021),(0,0,s*.509))
        for j in range(8):
            z=(j-3.5)*.122
            cyl(B+"copper",.057,.447,(s*.4,0,z),seg=20)
            for y in (-.205,.205):
                cyl(B+"steel",.06,.029,(s*.4,y,z),seg=16)
        for z in (-.46,0,.46):
            cyl(B+"satin",.012,.47,(s*.46,0,z),seg=12)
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
    box(B + "whitePaint", (0.16, 0.06, 0.004), (0, h * 0.3, 0.549))
    # connectors and mounting fittings
    box(B + "gold", (0.14, 0.05, 0.06), (0, h / 2 + 0.025, -d * 0.3), bevel=0.004)
    cyl(B + "steel", 0.025, 0.05, (-0.12, h / 2 + 0.03, -d * 0.3), seg=16)
    cyl(B + "steel", 0.025, 0.05, (0.12, h / 2 + 0.03, -d * 0.3), seg=16)
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(B + "steel", (0.07, 0.04, 0.07), (sx * (w / 2 - 0.05), -h / 2 - 0.015, sz * (d / 2 - 0.05)), bevel=0.004)

    # Four independently retained cell blocks, common bus and side plates.
    for i in range(4):
        x=(i-1.5)*.216
        box(B+"anodised",(.21,.426,.012),(x,0,.532))
        box(B+"satin",(.192,.406,.008),(x,0,.54),bevel=.003)
        box(B+"graphite",(.16,.047,.005),(x,.086,.546))
        for y in (-.18,.18):
            for side in (-1,1):
                cyl(B+"steel",.009,.008,(x+side*.078,y,.547),(math.pi/2,0,0),seg=6)
        for side in (-1,1):
            box(B+"satin",(.011,.054,.183),(side*.478,-.14,(i-1.5)*.22))
        if not LOD:
            for j in range(6):
                box(B+"gold",(.011,.022,.003),(x+(j-2.5)*.023,.086,.55))
    for sign in (-1,1):
        box(B+"satin",(.056,.026,.87),(sign*.399,.291,0))
        box(B+"harnessOrange",(.028,.014,.82),(sign*.28,.29,0))
        for i in range(5):
            box(B+"anodised",(.052,.031,.023),(sign*.28,.289,(i-2)*.204))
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
            box(B + "darkMetal", (0.002+(i%3)*0.001,0.028,0.001), (-0.066+i*0.009,0.16,.5514))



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

    # Side drive actuator and terminal box straddle the output bearing.
    side=(0,0,math.pi/2)
    box(S+"anodised",(.155,.157,.21),(.192,0,-.013),bevel=.01)
    box(S+"satin",(.012,.15,.208),(.272,0,-.013))
    cyl(S+"anodised",.068,.15,(-.218,0,0),side,seg=28)
    for x in (-.211,-.274,-.294):
        cyl(S+"aluminium",.074,.009,(x,0,0),side,seg=32)
    cyl(S+"steel",.042,.024,(-.304,0,0),side,seg=24)
    for z in (-.053,.035):
        box(S+"gold",(.013,.083,.045),(.285,0,z))
        box(S+"darkMetal",(.013,.065,.028),(.289,0,z))
        if not LOD:
            for y in (-.024,-.012,0,.012,.024):
                cyl(S+"gold",.003,.009,(.297,y,z),side,seg=8)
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
            for k in range(5):
                ring(T + "aluminium", 0.132, 0.113, .008, (px - 0.028 + k * 0.035, 0.16, pz), (0, math.pi / 2, 0), seg=24)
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

    # Stainless manifolds, captive tank bands and instrumentation block.
    for y in (.206,.423):
        ring(T+"satin",.167,.156,.016,(.25,y,-.2),seg=36)
    cyl(T+"aluminium",.059,.024,(.25,.542,-.2),seg=24)
    box(T+"anodised",(.26,.09,.18),(-.32,.106,-.235),bevel=.004)
    box(T+"satin",(.268,.015,.185),(-.32,.157,-.235))
    for i in range(3):
        x=-.396+.076*i
        cyl(T+"steel",.023,.033,(x,.18,-.235),seg=12)
        cyl(T+"gold",.015,.009,(x,.20,-.235),seg=8)
        pipe(T+"steel",[(x,.18,-.237),(x,.18,-.34),(.195,.18,-.34),(.195,.244,-.294)]
             if i==0 else [(x,.18,-.235),(x,.18,-.145),(x,.165,-.093)],.006,bend=.022)
    for x,z in ((-.3,0),(.3,.18)):
        for end in (-.066,.145):
            ring(T+"steel",.146,.107,.016,(x+end,.16,z),(0,0,math.pi/2),seg=24)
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
    n = detail(16, 9)
    prof = [((i / n) * R, -((i / n) * R) ** 2 / (4 * f)) for i in range(n + 1)]
    back = [(r, y + 0.012) for r, y in reversed(prof)]
    lathe(D + "graphite", prof + back, (0, y0, 0), seg=64)
    torus(D + "anodised", R, 0.009, (0, y0 - R * R / (4 * f) + 0.006, 0), (math.pi / 2, 0, 0), seg=64, minor=8)
    # Dark composite radial web and conductive perimeter tape.
    edge=y0-R*R/(4*f)
    ring(D+"graphite",R+.001,R-.009,.052,(0,edge+.027,0),seg=56)
    ring(D+"steel",R+.002,R-.006,.005,(0,edge+.054,0),seg=56)
    for i in range(8):
        a = TAU*i/8
        def radial(r,y):
            return (math.cos(a)*r,y,math.sin(a)*r)
        points = [radial(x, y0-x*x/(4*f)+.018) for x in (.064,.22,.346,.44)]
        for start,end in zip(points,points[1:]):
            rod(D+"graphite",start,end,.012,seg=8)
        rod(D+"graphite",radial(.067,y0+.091),radial(.443,edge+.048),.011,seg=8)
        box(D+"satin",(.026,.015,.029),radial(.44,edge+.048),(0,-a,0))
        if not LOD:
            box(D+"whitePaint",(.024,.005,.033),radial(.346,y0-.346**2/(4*f)+.028),(0,-a,0))
    cyl(D+"satin",.08,.085,(0,y0+.05,0),seg=24)
    # Roman-style six-spoke feed spider and an insulated coax along one rib.
    fy=y0-f
    for i in range(6):
        a=TAU*i/6
        outer=(math.cos(a)*.432,y0-.432**2/(4*f),math.sin(a)*.432)
        elbow=(math.cos(a)*.122,fy+.084,math.sin(a)*.122)
        inner=(math.cos(a)*.029,fy+.025,math.sin(a)*.029)
        rod(D+"graphite",outer,elbow,.011,seg=8)
        rod(D+"graphite",elbow,inner,.011,seg=8)
        cyl(D+"anodised",.018,.025,outer,seg=12)
        if not LOD:
            cyl(D+"gold",.006,.009,(outer[0],outer[1]-.014,outer[2]),seg=8)
    cyl(D+"gold",.044,.082,(0,fy+.031,0),r2=.018,seg=28)
    cyl(D+"anodised",.033,.036,(0,fy-.02,0),seg=24)
    for j in range(detail(6,3)):
        y=j*.009
        ring(D+"steel",.029+y*.32,.017,.004,(0,fy+.019+y,0),seg=24)
    cyl(D+"gold",.028,.051,(0,y0-.02,0),seg=24)
    pipe(D+"coldBlue",[(.056,y0+.085,.012),(.31,y0-.034,.012),(.453,edge+.03,.012),
         (.46,edge-.012,.012),(.422,edge-.017,.012),(.122,fy+.082,.012),(.025,fy+.016,.012)],.004,bend=.021)
    for s in (-1,1):
        cyl(D+"satin",.056,.049,(s*.076,-.46,0),(0,0,math.pi/2),seg=20)
        cyl(D+"gold",.018,.009,(s*.103,-.46,0),(0,0,math.pi/2),seg=12)
        box(D+"mliSilver",(.086,.145,.09),(s*.058,-.162,0),bevel=.004)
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
    face = box(C + "trayCompute", (w, U * 0.94, 0.012), (0, 0, dep / 2))
    # Blender's default cube unwrap only covers a fraction of the fascia.
    def map_plane(o, top=False):
        uv = o.data.uv_layers.active.data
        for poly in o.data.polygons:
            for i in poly.loop_indices:
                p=o.data.vertices[o.data.loops[i].vertex_index].co
                if top:
                    uv[i].uv=(p.x/0.49+0.5, 0.5-p.z/0.62)
                elif poly.normal.z>0.9:
                    uv[i].uv=(0.5+p.x/w,0.5+p.y/(U*0.94))
                else:
                    uv[i].uv=(0.002,0.5)
    map_plane(face)
    for s in (-1, 1):
        pipe(C + "steel", [(s * 0.2, 0.01, dep / 2 + 0.006), (s * 0.2, 0.01, dep / 2 + 0.04), (s * 0.24, 0.01, dep / 2 + 0.04), (s * 0.24, 0.01, dep / 2 + 0.006)], 0.004, bend=0.01)
    pcb_y = floor + 0.004
    map_plane(box(C + "pcb", (w - 0.04, 0.003, 0.62), (0, pcb_y, 0.05)), True)
    xs = [-0.18, -0.06, 0.06, 0.18]
    for x in xs:
        z = 0.18
        box(C + "carbon", (0.115, 0.004, 0.1), (x, pcb_y + 0.003, z))
        box(C + "copper", (0.11, 0.02, 0.092), (x, pcb_y + 0.015, z), bevel=0.002)
        box(C + "aluminium", (0.11, 0.004, 0.055), (x, pcb_y + 0.027, z))
        for sx in (-1, 1):
            for sz in (-1, 1):
                if LOD == 0:
                    cyl(C + "steel", 0.004, 0.006, (x + sx * 0.048, pcb_y + 0.028, z + sz * 0.04), seg=6)
        # barbs for the cold-plate loop
        cyl(T + "steel", 0.006, 0.014, (x - 0.03, pcb_y + 0.02, z - 0.05), (math.pi / 2, 0, 0), seg=12)
        cyl(T + "steel", 0.006, 0.014, (x + 0.03, pcb_y + 0.02, z - 0.05), (math.pi / 2, 0, 0), seg=12)
        for s in (-1,1):
            m = "coldBlue" if s<0 else "hotRed"
            # Feed and return have different heights where they cross in plan.
            y = 0.011 if s<0 else -0.001
            z0 = 0.064 if s<0 else 0.033
            pipe(T+m,[(x+s*0.03,pcb_y+0.02,0.124),(x+s*0.03,y,0.094),(x+s*0.03,y,z0)],0.004,bend=0.009,seg=8)
        if not LOD:
            for j in range(7):
                box(C+"steel",(0.0015,0.001,0.041),(x-0.04+j*0.004,0.013,0.18))
            box(C+"darkMetal",(0.035,0.001,0.016),(x+0.021,0.013,0.18))
            for j in range(7):
                box(C+"aluminium",(0.001+(j%3)*0.00055,0.001,0.01),(x+0.009+j*0.0038,0.0137,0.18))
        # LPDDR / HBM side modules
        if LOD == 0:
            for sx in (-1, 1):
                box(C + "darkMetal", (0.008, 0.003, 0.07), (x + sx * 0.062, pcb_y + 0.003, z))
    for s in (-1,1):
        m = "coldBlue" if s<0 else "hotRed"
        y = 0.011 if s<0 else -0.001
        z0 = 0.064 if s<0 else 0.033
        pipe(T+m,[(s*0.20,0.006,-0.435),(s*0.20,0.006,-0.38),(s*0.249,y,-0.33),
                  (s*0.249,y,z0),(-s*0.15,y,z0)],0.0047,bend=0.016,seg=10)
        if not LOD:
            for z in (-0.285,-0.135,-0.035):
                box(C+"steel",(0.019,0.015,0.009),(s*0.249,y,z))
    for x in (-0.105, 0.105):
        box(H + "carbon", (0.08, 0.004, 0.08), (x, pcb_y + 0.003, -0.06))
        box(H + "copper", (0.075, 0.016, 0.075), (x, pcb_y + 0.012, -0.06), bevel=0.002)
        box(H + "darkMetal", (0.05, 0.003, 0.02), (x, pcb_y + 0.003, -0.13))
        box(H+"aluminium",(0.066,0.006,0.054),(x,0.007,-0.06))
        for s in (-1,1):
            y = 0.011 if s<0 else -0.001
            z0 = 0.064 if s<0 else 0.033
            pipe(T+("coldBlue" if s<0 else "hotRed"),[(x+s*0.017,0.002,-0.023),(x+s*0.017,y,-0.009),
                    (x+s*0.017,y,z0)],0.0038,bend=0.007,seg=8)
            if not LOD:
                for j in range(6):
                    box(H+"darkMetal",(0.015,0.006,0.008),(x+s*0.049,-0.009,-0.087+0.011*j))
    # Network cards with shielded cages, gold contacts and voltage regulators.
    for i in range(4):
        x=(i-1.5)*0.115
        map_plane(box(H+"pcb",(0.103,0.003,0.17),(x,-0.012,-0.337)), True)
        box(H+"darkMetal",(0.057,0.009,0.058),(x,-0.004,-0.325))
        if not LOD:
            for j in range(9):
                box(H+"steel",(0.003,0.009,0.053),(x-0.023+j*0.00575,0.005,-0.325))
            for j in range(8):
                box(H+"gold",(0.004,0.001,0.013),(x-0.035+j*0.01,-0.01,-0.26))
            for j in (-1,1):
                box(H+"aluminium",(0.014,0.014,0.042),(x+j*0.04,-0.004,-0.327))
    map_plane(box(C+"pcb",(0.49,0.004,0.105),(0,-0.013,0.412)), True)
    for i in range(4):
        x=0.042+i*0.049
        box(H+"steel",(0.038,0.019,0.095),(x,0,0.422))
        if not LOD:
            for j in range(6):
                box(H+"aluminium",(0.002,0.004,0.07),(x-0.013+j*0.005,0.011,0.423))
    # NVLink and power connectors along the rear edge, busbar clip
    for i in range(detail(8, 4)):
        box(H + "darkMetal", (0.04, 0.02, 0.018), (-0.22 + i * 0.063 * (8 / detail(8, 4)) * 0.85, pcb_y + 0.012, -0.47))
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
        for i in range(12):
            x = -0.215+i*0.039
            box(C+"darkMetal",(0.021,0.008,0.028),(x,pcb_y+0.005,0.284))
            for z in (0.258,0.31):
                cyl(C+"aluminium",0.005,0.012,(x,pcb_y+0.007,z),seg=8)



def astronaut():
    """EVA inspection pose. Metres, face +Z, helmet crown +0.775, soles -1.025."""
    S, F, V, J, B, G, R, P = "_|suit", "_|suitSoft", "_|visor", "_|joint", "_|boot", "_|glove", "_|stripe", "_|panel"
    blue, dark = "_|blue", "_|seal"
    forward = (math.pi / 2, 0, 0)

    def form(name, mat, loops, caps=True):
        """Stitch cross-sections, keeping the folds in the silhouette at both LODs."""
        n = len(loops[0])
        faces = []
        for j in range(len(loops)-1):
            for i in range(n):
                a, b = j*n+i, j*n+(i+1)%n
                faces.append((a, b, b+n, a+n))
        if caps:
            faces += [tuple(reversed(range(n))), tuple(range((len(loops)-1)*n, len(loops)*n))]
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([v for row in loops for v in row], [], faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(material(mat))
        return obj

    def power(x, exponent):
        return math.copysign(abs(x)**exponent, x)

    def loft(name, mat, rows, exponent=0.86, n=16):
        # Elliptical sections in XZ, bottom to top.
        angles = [TAU*i/segs(n) for i in range(segs(n))]
        return form(name, mat, [[(cx+w*power(math.cos(a), exponent), y, z-d*power(math.sin(a), exponent))
                                 for a in angles] for y,cx,z,w,d in rows])

    def sleeve(name, a, b, profile, mat=F, folds=0, n=14):
        axis = (b-a).normalized()
        u = Vector((1,0,0))
        u = (u-axis*u.dot(axis)).normalized()
        v = axis.cross(u)
        loops = []
        if LOD and folds:
            profile = profile[0:-1:2]+[profile[-1]]
        for j,(t,r) in enumerate(profile):
            row = []
            for i in range(segs(n)):
                theta = TAU*i/segs(n)
                f = 0 if j==0 or j==len(profile)-1 else folds
                offset = f*math.sin(2*theta+j*0.68)
                radius = r+f*0.4*math.cos(3*theta-j)
                row.append(a.lerp(b,t)+axis*offset+(u*math.cos(theta)+v*math.sin(theta))*radius)
            loops.append(row)
        return form(name, mat, loops)

    def air_hose(path):
        # Round corners without gaps at the elbow. Transport the ring frame
        # along the hose so it stays circular even where it wraps behind the arm.
        points = [path[0]]
        for a,b,c in zip(path,path[1:],path[2:]):
            p, q = b.lerp(a,0.38), b.lerp(c,0.38)
            for t in ([0,1] if LOD else [0,0.33,0.67,1]):
                points.append(p.lerp(b,t).lerp(b.lerp(q,t),t))
        points.append(path[-1])
        u = Vector((1,0,0))
        rings = []
        for i,p in enumerate(points):
            axis = (points[min(i+1,len(points)-1)]-points[max(i-1,0)]).normalized()
            u = (u-axis*u.dot(axis)).normalized()
            v = axis.cross(u)
            n = 6 if LOD else 10
            rings.append([p+(u*math.cos(TAU*j/n)+v*math.sin(TAU*j/n))*0.017 for j in range(n)])
            if not LOD and i in [3,9,15,21]:
                rod(J,p-axis*0.006,p+axis*0.006,0.0195,seg=10)
        form("Umbilical",B,rings)

    def band(mat, a, b, t, radius, width):
        d = (b-a).normalized()*width*0.5
        c = a.lerp(b,t)
        rod(mat,c-d,c+d,radius,seg=16)

    # Insulated lower torso and composite chest. The belt carries the tether eye.
    loft("Lower torso",F,[(-0.283,0,0,0.158,0.116),(-0.225,0,0,0.205,0.153),
         (-0.164,0,0,0.202,0.151),(-0.147,0,0,0.188,0.14),(-0.096,0,0,0.198,0.157),
         (-0.077,0,0,0.188,0.15),(-0.018,0,0,0.19,0.145),(0.06,0,0,0.19,0.16)])
    loft("Waist bearing",J,[(-0.116,0,0,0.202,0.157),(-0.085,0,0,0.202,0.157)])
    loft("Hard upper torso",S,[(-0.03,0,0,0.181,0.157),(0.02,0,0,0.205,0.169),
         (0.193,0,0,0.22,0.181),(0.294,0,-0.009,0.254,0.168),
         (0.361,0,-0.008,0.209,0.151),(0.408,0,0,0.132,0.12)],0.8,20)
    box(P,(0.14,0.047,0.036),(0,-0.102,0.16))
    box(J,(0.067,0.031,0.016),(0,-0.102,0.183))
    for sign in (-1,1):
        box(P,(0.059,0.046,0.058),(sign*0.187,-0.1,0.083))
        if not LOD or sign<0:
            torus(J,0.028,0.006,(sign*0.207,-0.126,0.112),seg=16,minor=5)
    # Back frame, life support backpack, thermal covers, service access and air hoses.
    box(P,(0.398,0.51,0.093),(0,0.161,-0.178))
    box(S,(0.446,0.545,0.211),(0,0.169,-0.273),bevel=0.027)
    box(B,(0.422,0.128,0.194),(0,-0.166,-0.274),bevel=0.018)
    box(F,(0.373,0.399,0.02),(0,0.213,-0.377))
    box(J,(0.404,0.037,0.192),(0,0.457,-0.263))
    for sign in (-1,1):
        x = sign*0.15
        box(B,(0.029,0.528,0.015),(x,0.163,-0.389))
        box(P,(0.038,0.051,0.018),(x,-0.021,-0.399))
        box(B,(0.054,0.112,0.067),(sign*0.212,0.04,-0.277))
        if not LOD:
            box(P,(0.067,0.052,0.018),(x,0.358,-0.397))
            if sign>0:
                for j in range(5):
                    box(J,(0.112,0.009,0.014),(0,0.026+j*0.021,-0.389))
        col = blue if sign<0 else R
        cyl(P,0.038,0.048,(sign*0.107,0.036,0.164),forward,seg=14)
        cyl(col,0.032,0.023,(sign*0.107,0.036,0.195),forward,seg=14)
        cyl(J,0.026,0.034,(sign*0.107,0.036,0.218),forward,seg=12)
        # Keep the umbilical outside the pressure garment and under the arm.
        path = [Vector((sign*x,y,z)) for x,y,z in [(0.107,0.036,0.229),(0.11,0.025,0.252),
                (0.142,-0.033,0.255),(0.21,-0.064,0.18),(0.247,-0.06,0.068),
                (0.259,-0.05,-0.054),(0.258,0.031,-0.147),(0.227,0.04,-0.25)]]
        air_hose(path)
    # Chest control panel, keyed toggles and bordered readout.
    box(S,(0.272,0.144,0.117),(0,0.194,0.192),bevel=0.013)
    box(P,(0.245,0.115,0.024),(0,0.199,0.25))
    box(J,(0.147,0.052,0.017),(-0.029,0.218,0.265))
    box(dark,(0.132,0.039,0.019),(-0.029,0.218,0.268))
    box(blue,(0.085,0.008,0.009),(-0.041,0.219,0.278))
    for i in range(5):
        cyl([R,B,B,B,blue][i],0.009,0.016,(-0.084+i*0.032,0.166,0.266),forward,seg=8)
    cyl(J,0.026,0.018,(0.082,0.211,0.267),forward,seg=12)
    box(dark,(0.009,0.034,0.012),(0.082,0.211,0.277),(0,0,-0.51))

    # Helmet with a recessed, domed gold sun shield. Use a rounded window
    # instead of a second sphere. Successive lips follow its exact perimeter.
    cyl(P,0.143,0.053,(0,0.405,0.005),seg=24)
    cyl(J,0.153,0.028,(0,0.431,0.005),seg=24)
    sphere(S,0.185,(0,0.59,0.013),(1.02,1,1.04),seg=32)
    count = detail(36,20)
    def window(scale, height):
        return [(0.159*scale*power(math.cos(t),0.81),0.588+0.134*scale*power(math.sin(t),0.88),
                 height-0.034*scale**2*math.cos(t)**2) for t in (TAU*i/count for i in range(count))]
    form("Visor housing",S,[window(1.11,0.093),window(1.10,0.168),window(1.035,0.179)],False)
    form("Visor gasket",dark,[window(1.037,0.178),window(1.01,0.184),window(0.973,0.181)],False)
    form("Sun visor",V,[window(t,0.245-0.065*t*t) for t in
         ([0.98,0.75,0.5,0.24,0.07] if LOD else [0.98,0.92,0.83,0.72,0.61,0.5,0.38,0.27,0.15,0.05])],False)
    form("Shield centre",V,[window(0.07 if LOD else 0.05,0.245-0.065*(0.07 if LOD else 0.05)**2),
                           window(0,0.245)],False)
    for sign in (-1,1):
        x = sign*0.184
        box(B,(0.056,0.132,0.107),(x,0.619,0.037),bevel=0.012)
        for h in [0.599,0.651]:
            cyl(P,0.024,0.027,(x,h,0.095),forward,seg=12)
            cyl(S,0.017,0.01,(x,h,0.111),forward,seg=12)
        cyl(J,0.035,0.014,(sign*0.205,0.568,0.015),(0,0,math.pi/2),seg=16)
    box(P,(0.061,0.038,0.088),(0.117,0.733,0.018))
    cyl(dark,0.015,0.026,(0.117,0.733,0.067),forward,seg=12)

    if not LOD:
        # Thermal collar edging, upper torso seam and recessed panel keys.
        cyl(dark,0.144,0.009,(0,0.414,0.005),seg=24)
        for sign in (-1,1):
            box(B,(0.028,0.109,0.028),(sign*0.158,0.283,0.122),(0,0,-0.28*sign))
            box(P,(0.044,0.032,0.021),(sign*0.145,0.308,0.141))
            for y in [0.157,0.24]:
                cyl(J,0.006,0.012,(sign*0.109,y,0.265),forward,seg=6)
        for j in range(4):
            box(S,(0.008,0.018,0.004),(-0.085+j*0.012,0.217,0.281))
        # Mission patch with an orbital arc on the chest.
        cyl(P,0.036,0.016,(0.084,0.313,0.154),forward,seg=18)
        cyl(blue,0.031,0.009,(0.084,0.313,0.164),forward,seg=18)
        rod(S,(0.061,0.302,0.171),(0.104,0.326,0.171),0.003,seg=6)
        cyl(S,0.008,0.008,(0.084,0.313,0.173),forward,seg=10)
        for j in range(3):
            box(P,(0.054,0.007,0.018),(-0.081,0.295+j*0.014,0.153))
        # Keepers on the side of the life-support pack.
        for sign in (-1,1):
            for y in [0.119,0.304]:
                box(B,(0.012,0.021,0.168),(sign*0.223,y,-0.274))
                box(P,(0.02,0.04,0.035),(sign*0.227,y,-0.258))
            box(P,(0.014,0.119,0.087),(sign*0.223,0.21,-0.27))
            for j in range(5):
                box(J,(0.014,0.008,0.064),(sign*0.23,0.17+j*0.02,-0.27))
    # Offset knees and elbows for a braced, weightless pose. Bearings are
    # perpendicular to the actual limb axis, including the wrist locks.
    for sign in (-1,1):
        left = sign<0
        shoulder = Vector((sign*0.244,0.294,0))
        elbow = Vector((-0.418,0.132,0.144) if left else (0.339,0.048,0.041))
        wrist = Vector((-0.469,0.222,0.376) if left else (0.288,-0.069,0.277))
        sphere(S,0.114,shoulder,(1,1.04,1.02),seg=16)
        sleeve("Upper arm",shoulder,elbow,[(0,0.098),(0.14,0.108),(0.23,0.105),(0.44,0.097),
               (0.57,0.101),(0.62,0.089),(0.78,0.096),(0.89,0.085),(1,0.082)],folds=0.008)
        band(J,shoulder,elbow,0.16,0.112,0.029)
        band(R,shoulder,elbow,0.41,0.108,0.043)
        sphere(B,0.082,elbow,seg=14)
        sleeve("Gauntlet",elbow,wrist,[(0,0.081),(0.13,0.079),(0.2,0.088),(0.29,0.079),
               (0.41,0.085),(0.69,0.074),(0.74,0.08),(0.88,0.066),(1,0.063)],folds=0.007)
        band(P,elbow,wrist,0.91,0.071,0.031)
        band(J,elbow,wrist,0.962,0.072,0.018)
        band(R,elbow,wrist,0.844,0.074,0.013)
        axis = (wrist-elbow).normalized()
        lateral = axis.cross(Vector((sign,0,0))).normalized()
        palm = wrist+axis*0.08
        inward = axis.cross(lateral)
        sleeve("Glove",wrist,palm+axis*0.022,[(0,0.061),(0.45,0.062),(0.8,0.055),(1,0.049)],G,n=12)
        for f in range(4):
            root = palm+lateral*((f-1.5)*0.024)
            tip = root + axis*(0.088-0.01*abs(f-1)) + inward*0.034
            mid = root.lerp(tip,0.62)-inward*0.014
            rod(G,root,mid,0.014,seg=8)
            rod(B,mid,tip,0.013,seg=8)
            if not LOD:
                sphere(B,0.013,tip,seg=8)
        rod(G,wrist+axis*0.048+inward*0.035,palm+inward*0.075+lateral*0.024,0.021,seg=10)
        rod(B,palm+inward*0.075+lateral*0.024,palm+axis*0.039+inward*0.079,0.018,seg=10)
        if not LOD:
            sphere(G,0.021,palm+inward*0.075+lateral*0.024,seg=8)
            sphere(B,0.018,palm+axis*0.039+inward*0.079,seg=8)
        hip = Vector((sign*0.108,-0.205,0.003))
        knee = Vector((-0.156,-0.507,0.184) if left else (0.151,-0.553,0.07))
        ankle = Vector((-0.2,-0.823,0.012) if left else (0.182,-0.902,-0.032))
        sleeve("Thigh",hip,knee,[(0,0.108),(0.2,0.116),(0.3,0.117),(0.57,0.105),
                (0.72,0.112),(0.81,0.098),(0.89,0.105),(1,0.091)],folds=0.01,n=16)
        band(R,hip,knee,0.38,0.127,0.047)
        sphere(B,0.096,knee,seg=16)
        sphere(S,0.086,knee+Vector((0,0,0.058)),(0.94,1.06,0.63),seg=14)
        sleeve("Shin",knee,ankle,[(0,0.09),(0.12,0.087),(0.18,0.102),(0.23,0.089),
               (0.34,0.104),(0.6,0.097),(0.7,0.1),(0.81,0.086),(1,0.081)],folds=0.009)
        if not LOD:
            # Compression pleats sewn on either side of the flexible joints.
            for a,b,t,r in [(elbow,wrist,0.27,0.09),(elbow,wrist,0.38,0.087),
                            (hip,knee,0.77,0.11),(hip,knee,0.87,0.105),
                            (knee,ankle,0.15,0.104),(knee,ankle,0.25,0.10)]:
                sleeve("Pleat",a,b,[(t-0.045,r-0.01),(t-0.012,r+0.002),(t+0.044,r-0.008)],S,folds=0.005,n=12)
            band(J,hip,knee,0.16,0.117,0.018)
            band(P,knee,ankle,0.873,0.096,0.019)
            # Padded wrist-mounted checklist.
            if not left:
                box(B,(0.102,0.048,0.115),(0.32,0.071,0.176),(0.47,0,0.15),bevel=0.007)
                box(S,(0.081,0.02,0.097),(0.32,0.094,0.189),(0.47,0,0.15))
        # Leg storage pocket, flap and fabric closure.
        x,y,z = hip.lerp(knee,0.52)
        box(S,(0.045,0.146,0.135),(x+sign*0.098,y,z),bevel=0.009)
        box(B,(0.012,0.056,0.135),(x+sign*0.125,y+0.038,z))
        box(P,(0.015,0.032,0.04),(x+sign*0.128,y+0.01,z))
        x,y,z = ankle
        band(B,knee,ankle,0.87,0.094,0.039)
        loft("Overboot",B,[(y-0.106,x,z+0.056,0.089,0.158),(y-0.066,x,z+0.056,0.092,0.159),
             (y-0.039,x,z+0.045,0.085,0.146),(y+0.012,x,z,0.083,0.094),(y+0.058,x,z,0.087,0.092)],0.57)
        loft("Sole",P,[(y-0.123,x,z+0.056,0.09,0.161),(y-0.099,x,z+0.056,0.09,0.161)],0.55)
        if not LOD:
            box(F,(0.157,0.027,0.049),(x,y-0.016,z+0.106),(0.39,0,0))
            box(P,(0.053,0.026,0.045),(x,y+0.001,z+0.115),(0.39,0,0))
            for j in range(5):
                box(J,(0.14,0.006,0.017),(x,y-0.123,z-0.047+j*0.05))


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
