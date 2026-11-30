"""Render a quick look at one or more GLB files, for checking art without opening the Explorer.

  blender --background --python tools/blender_preview.py -- out.png model.glb [model2.glb ...] [--frame N] [--clip Name] [--view front|three|side|back] [--size 900]

Models are laid out left to right. Not part of the scene build.
"""
import sys
import math
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
out, rest = argv[0], argv[1:]
opts = {'--frame': None, '--clip': None, '--view': 'three', '--size': '900'}
files = []
i = 0
while i < len(rest):
    if rest[i] in opts:
        opts[rest[i]] = rest[i + 1]
        i += 2
    else:
        files.append(rest[i])
        i += 1

bpy.ops.wm.read_factory_settings(use_empty=True)
cursor = 0.0
lo, hi = Vector((1e9, 1e9, 1e9)), Vector((-1e9, -1e9, -1e9))
for path in files:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    if opts['--clip']:
        for o in new:
            if o.animation_data:
                act = next((a for a in bpy.data.actions if opts['--clip'].lower() in a.name.lower()), None)
                if act:
                    o.animation_data.action = act
    if opts['--frame']:
        bpy.context.scene.frame_set(int(opts['--frame']))
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == 'MESH' for c in o.bound_box]
    if not pts:
        continue
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    shift = Vector((cursor - mn.x, 0, 0))
    for o in new:
        if o.parent is None:
            o.location += shift
    cursor += (mx.x - mn.x) * 1.15
    for p in (mn + shift, mx + shift):
        lo = Vector((min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)))
        hi = Vector((max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)))

centre, size = (lo + hi) / 2, max((hi - lo).x, (hi - lo).z, (hi - lo).y)
direction = {'front': Vector((0, -1, .15)), 'three': Vector((.7, -1, .45)), 'side': Vector((1, 0, .15)), 'back': Vector((0, 1, .2)), 'top': Vector((0, -.01, 1))}[opts['--view']].normalized()
cam_data = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_data)
bpy.context.scene.collection.objects.link(cam)
cam.location = centre + direction * size * 1.9
cam.rotation_euler = (centre - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam_data.clip_end = 1000
bpy.context.scene.camera = cam
for name, energy, angle in (('key', 4, (math.radians(50), 0, math.radians(35))), ('fill', 1.5, (math.radians(60), 0, math.radians(-120)))):
    light = bpy.data.objects.new(name, bpy.data.lights.new(name, 'SUN'))
    light.data.energy = energy
    light.rotation_euler = angle
    bpy.context.scene.collection.objects.link(light)
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (.06, .07, .09, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 1.2
bpy.context.scene.world = world
scene = bpy.context.scene
for engine in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        pass
scene.render.resolution_x = int(opts['--size'])
scene.render.resolution_y = int(int(opts['--size']) * .66)
scene.render.filepath = out
scene.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(write_still=True)
print('PREVIEW', out, 'bounds', [round(v, 2) for v in lo], [round(v, 2) for v in hi])
