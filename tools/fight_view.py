"""Draw what tools/fight_dump.cjs wrote down, from the game camera, to check a moment of the fight
without the Explorer. Not part of the scene build.

  blender --background --python tools/fight_view.py -- moment.json out.png [--size 1280]

Scene space is left-handed with y up, and the Explorer mirrors a model's X. Embedding scene (x, y, z)
in Blender as (-x, -z, y) accounts for both: Blender's importer puts glTF (x, y, z) at (x, -z, y),
which is the mirrored model, so every entity's world matrix M becomes C M C^-1 and nothing else moves.

Lighting here is flat and even: this shows where things are and how they are coloured, not how the
Explorer will light them.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
data = json.load(open(argv[0]))
out = os.path.abspath(argv[1])
width = int(argv[argv.index('--size') + 1]) if '--size' in argv else 1280
root = os.getcwd()

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
# The importer turns clip seconds into frames at the scene's rate, so this has to be set first.
scene.render.fps = 30
C = Matrix(((-1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
CI = C.inverted()


def world(m):
    """A column-major scene matrix as a Blender one."""
    return C @ Matrix([[m[c * 4 + r] for c in range(4)] for r in range(4)]) @ CI


def material(item, facing=False):
    mat = bpy.data.materials.new('m')
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    output = nodes.new('ShaderNodeOutputMaterial')
    c = item.get('color', {'r': .8, 'g': .8, 'b': .8, 'a': 1})
    g = item.get('glow', c if item.get('unlit') else {'r': 0, 'g': 0, 'b': 0})
    strength = 1 if item.get('unlit') else item.get('strength', 0)
    shader = nodes.new('ShaderNodeBsdfPrincipled')
    shader.inputs['Base Color'].default_value = (c['r'], c['g'], c['b'], 1)
    shader.inputs['Roughness'].default_value = .6
    shader.inputs['Emission Color'].default_value = (g['r'], g['g'], g['b'], 1)
    shader.inputs['Emission Strength'].default_value = min(strength, 4) * .8
    alpha = c.get('a', 1)
    texture = item.get('texture')
    tex = None
    if texture and os.path.exists(os.path.join(root, texture)):
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(os.path.join(root, texture))
        tint = nodes.new('ShaderNodeMixRGB')
        tint.blend_type = 'MULTIPLY'
        tint.inputs['Fac'].default_value = 1
        tint.inputs['Color2'].default_value = (g['r'], g['g'], g['b'], 1) if not item.get('unlit') else (c['r'], c['g'], c['b'], 1)
        links.new(tex.outputs['Color'], tint.inputs['Color1'])
        links.new(tint.outputs['Color'], shader.inputs['Emission Color'])
        links.new(tint.outputs['Color'], shader.inputs['Base Color'])
    if item.get('blend') or item.get('cutout'):
        if tex:
            links.new(tex.outputs['Alpha'], shader.inputs['Alpha'])
        else:
            shader.inputs['Alpha'].default_value = alpha
        for attr, value in (('surface_render_method', 'BLENDED'), ('blend_method', 'BLEND')):
            try:
                setattr(mat, attr, value)
            except (AttributeError, TypeError):
                pass
    links.new(shader.outputs['BSDF'], output.inputs['Surface'])
    return mat


def primitive(kind):
    if kind == 'box':
        bpy.ops.mesh.primitive_cube_add(size=1)
    elif kind == 'sphere':
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.5, segments=32, ring_count=16)
        bpy.ops.object.shade_smooth()
    elif kind == 'cylinder':
        bpy.ops.mesh.primitive_cylinder_add(radius=.5, depth=1, vertices=32)
        bpy.ops.object.shade_smooth()
    else:
        # A scene plane stands in its local x-y; Blender's lies flat, so stand the mesh up.
        bpy.ops.mesh.primitive_plane_add(size=1)
        bpy.context.object.data.transform(Matrix.Rotation(math.radians(90), 4, 'X'))
    return bpy.context.object


cam_m = world([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
p, q = data['camera']['position'], data['camera']['rotation']
x, y, z, w = q['x'], q['y'], q['z'], q['w']
rot = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
       2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p['x'], p['y'], p['z'], 1]
scene_cam = Matrix([[rot[c * 4 + r] for c in range(4)] for r in range(4)])
right, up, forward, at = (C.to_3x3() @ scene_cam.to_3x3() @ Vector(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1))), None, None, None
right, up, forward = list(right)
at = C.to_3x3() @ Vector((p['x'], p['y'], p['z']))
cam_world = Matrix((right, up, -forward)).transposed().to_4x4()
cam_world.translation = at

for item in data['items']:
    kind = item['kind']
    if kind == 'text' or item.get('src') == 'models/weapon-pistol.glb':
        continue
    if kind == 'model':
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(root, item['src']))
        new = [o for o in bpy.data.objects if o not in before]
        holder = bpy.data.objects.new('entity', None)
        scene.collection.objects.link(holder)
        for o in new:
            if o.parent is None:
                o.parent = holder
        holder.matrix_world = world(item['matrix'])
        if item['src'] == 'models/boss-overseer.glb':
            clip = data['pose']['clip']
            action = next((a for a in bpy.data.actions if a.name == clip), None) or next((a for a in bpy.data.actions if clip.lower() in a.name.lower()), None)
            for o in new:
                if o.animation_data and action:
                    o.animation_data.action = action
                    try:
                        if action.slots and o.animation_data.action_slot is None:
                            o.animation_data.action_slot = action.slots[0]
                    except AttributeError:
                        pass
            if action:
                start, end = action.frame_range
                scene.frame_set(int(round(min(end, start + data['pose']['time'] * 30))))
        continue
    obj = primitive(kind)
    if item.get('billboard'):
        m = world(item['matrix'])
        size = m.to_scale()
        # Faces the camera: the plane's own +y is scene up, and it stands across the view.
        face = Matrix((right, forward, up)).transposed().to_4x4()
        face.translation = m.translation
        obj.matrix_world = face @ Matrix.Diagonal((size.x, 1, size.z, 1))
    else:
        obj.matrix_world = world(item['matrix'])
    obj.data.materials.append(material(item))

cam_data = bpy.data.cameras.new('cam')
cam_data.sensor_fit = 'VERTICAL'
cam_data.angle_y = math.radians(data['camera']['fov'])
cam_data.clip_start, cam_data.clip_end = .05, 200
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
cam.matrix_world = cam_world
scene.camera = cam
for name, where, energy in (('a', (8, 7.5, 6), 1100), ('b', (3, 5, 11), 600), ('c', (13, 5, 11), 600), ('d', (8, 4, 2), 600)):
    light = bpy.data.objects.new(name, bpy.data.lights.new(name, 'POINT'))
    light.data.energy = energy
    light.location = C.to_3x3() @ Vector(where)
    scene.collection.objects.link(light)
sky = bpy.data.worlds.new('w')
sky.use_nodes = True
sky.node_tree.nodes['Background'].inputs[0].default_value = (.03, .035, .05, 1)
scene.world = sky
for engine in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
    try:
        scene.render.engine = engine
        break
    except TypeError:
        pass
scene.render.resolution_x, scene.render.resolution_y = width, width * 9 // 16
scene.render.filepath = out
scene.render.use_file_extension = False
scene.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(write_still=True)
print('WROTE', out)
