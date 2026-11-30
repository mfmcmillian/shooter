"""Render a contact sheet of every animation clip in a GLB, to pick trims and contact frames by eye.

  blender --background --python tools/clip_sheet.py -- model.glb out_dir [--frames 10] [--view three|front|side]

Writes out_dir/<clip>.png, one strip of evenly spaced poses per clip, with the time of each pose in
the file tools/.work prints. Join or view the strips with any image tool.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
source, out_dir = os.path.abspath(args[0]), os.path.abspath(args[1])
count = int(args[args.index('--frames') + 1]) if '--frames' in args else 10
view = args[args.index('--view') + 1] if '--view' in args else 'three'
os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
scene = bpy.context.scene
for obj in list(bpy.data.objects):
    if obj.type == 'MESH' and obj.parent is None:
        bpy.data.objects.remove(obj)  # Meshy's bone-shape helper
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
if arm.animation_data:
    for track in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(track)

height = max((arm.matrix_world @ b.head_local).z for b in arm.data.bones) * 1.25
angle = {'three': math.radians(-35), 'front': 0, 'side': math.radians(-90)}[view]
distance = height * 3.4
cam_data = bpy.data.cameras.new('cam')
cam_data.lens = 50
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
cam.location = Vector((math.sin(angle) * distance, -math.cos(angle) * distance, height * .55))
cam.rotation_euler = (Vector((0, 0, height * .45)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam
for name, rotation, power in (('key', (.9, 0, .6), 4), ('fill', (1.2, 0, -2.2), 2)):
    light = bpy.data.lights.new(name, 'SUN')
    light.energy = power
    lamp = bpy.data.objects.new(name, light)
    lamp.rotation_euler = rotation
    scene.collection.objects.link(lamp)
world = bpy.data.worlds.new('w')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (.25, .28, .33, 1)
scene.world = world
for engine in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        pass
scene.render.resolution_x, scene.render.resolution_y = 260 * count, 330
scene.render.image_settings.file_format = 'PNG'
# Wide strip: the camera sees `count` characters side by side, each a copy of the pose at its time.
cam_data.type = 'ORTHO'
cam_data.ortho_scale = height * 1.35 * count
cam_data.sensor_fit = 'HORIZONTAL'

fps = scene.render.fps
for action in bpy.data.actions:
    arm.animation_data.action = action
    if hasattr(arm.animation_data, 'action_slot') and action.slots:
        arm.animation_data.action_slot = action.slots[0]
    start, end = action.frame_range
    times = []
    # One render per pose is simplest and robust; the strip is assembled by moving the camera.
    paths = []
    for i in range(count):
        frame = start + (end - start) * i / (count - 1)
        scene.frame_set(int(frame), subframe=frame - int(frame))
        times.append(round(frame / fps, 2))
        scene.render.resolution_x = 260
        cam_data.ortho_scale = height * 1.35
        path = os.path.join(out_dir, f'_{i}.png')
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        paths.append(path)
    print('SHEET', action.name, 'seconds', round((end - start) / fps, 3), 'times', times, flush=True)
    # Stitch with Blender's own image API so the tool needs nothing but Blender.
    import numpy as np
    tiles = []
    for path in paths:
        image = bpy.data.images.load(path)
        w, h = image.size
        tiles.append(np.array(image.pixels[:], dtype=np.float32).reshape(h, w, 4))
        bpy.data.images.remove(image)
        os.remove(path)
    strip = np.concatenate(tiles, axis=1)
    result = bpy.data.images.new('strip', strip.shape[1], strip.shape[0], alpha=True)
    result.pixels = strip.ravel()
    result.filepath_raw = os.path.join(out_dir, action.name + '.png')
    result.file_format = 'PNG'
    result.save()
    bpy.data.images.remove(result)
