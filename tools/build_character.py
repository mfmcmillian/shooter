"""Turn the raw Meshy downloads into the GLBs the scene loads.

  blender --background --python tools/build_character.py -- guard
  blender --background --python tools/build_character.py -- overseer
  blender --background --python tools/build_character.py -- overseer --probe Charged_Ground_Slam

For each character this picks the clips the game uses, retimes each to the length and contact
moment the rules expect (src/alien-animation.ts), blends clip ends into the idle pose so a cut
between clips does not pop, shrinks the textures to 1024, paints an emissive map from the glowing
trim, and exports one GLB per colour variant. For the Overseer it also bakes the head, hand and
chest positions of every frame into src/boss-sockets.ts, which is what gunfire is tested against.

--probe prints a source clip's turn (how far the shoulders face away from the camera), hip, hand
and head heights over time, to find contact moments and clips that turn their back on the player.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, '.work')
ROOT = os.path.dirname(HERE)
FPS = 30


def clip(source, anchors, loop=False, ease_in=0, ease_out=0, pin='full'):
    """anchors: (seconds in the built clip, seconds in the source clip) pairs, linear in between.
    pin: 'full' holds the hips over the origin, 'start' only removes the clip's starting offset."""
    return dict(source=source, anchors=anchors, loop=loop, ease_in=ease_in, ease_out=ease_out, pin=pin)


CHARACTERS = {
    'guard': dict(
        sources=['guard-anims.glb', 'guard-anims2.glb'], head_centre=1.8, glow_hue=.5, glow_width=.09,
        variants={'cyan': None, 'violet': .78, 'green': .33}, out='models/guard-{}.glb', sockets=None,
        # Four guards share the screen with a room's dressing and the gun; 3,200 each keeps the control room under 40,000.
        triangles=3200,
        clips={
            'Idle': clip('Combat_Stance', [(0, 0), (1.6667, 1.6667)], loop=True),
            'Stand': clip('Idle_3', [(0, 0), (9.9667, 9.9667)], loop=True),
            'Walk': clip('Walk_Fight_Forward_inplace', [(0, 0), (1.7, 1.7)], loop=True),
            'Run': clip('Standard_Forward_Charge_inplace', [(0, 0), (.7, .6333)], loop=True),
            # Both arms come down on the player .72 s in, as the rules expect.
            'Heavy': clip('Attack', [(0, .3), (.72, 1.06), (1.6, 2.5)], ease_in=3, ease_out=6, pin='start'),
            'Hit': clip('Hit_Reaction', [(0, .05), (.8333, 1.0)], ease_in=2, ease_out=5),
            'Death': clip('Knock_Down', [(0, .1), (1.4333, 1.8)], ease_in=2, pin='start'),
        }),
    'overseer': dict(
        sources=['overseer-anims.glb', 'overseer-anims2.glb', 'overseer-anims3.glb'], head_centre=1.845, glow_hue=.3, glow_width=.12,
        variants={'': None}, out='models/boss-overseer{}.glb', sockets='src/boss-sockets.ts',
        clips={
            'Idle': clip('Idle_5', [(0, 0), (2.4, 1.8333)], loop=True),
            'Run': clip('Standard_Forward_Charge_inplace', [(0, 0), (.7, .6333)], loop=True),
            'Menace': clip('Charged_Ground_Slam', [(0, .1), (1.3333, 1.3)], ease_in=4),
            'Heavy': clip('Charged_Ground_Slam', [(0, 1.3), (.45, 1.45), (.72, 1.72), (1.6, 3.0)], ease_out=6),
            'Leap': clip('Jumping_Punch', [(0, .35), (.98, 1.72), (1.5667, 2.6667)], ease_in=3, ease_out=6),
            'Nova': clip('Charged_Spell_Cast', [(0, 0), (1.9, 1.8), (2.9, 2.15), (3.8, 2.6667)], ease_in=4, ease_out=6),
            'Hit': clip('Hit_Reaction_1', [(0, 0), (.8333, 1.2)], ease_in=2, ease_out=5),
            'Roar': clip('Zombie_Scream', [(0, 0), (2.8, 2.8)], ease_in=4, ease_out=6),
            'Death': clip('Electrocuted_Fall', [(0, .5), (1.3, 3.4), (2.5, 5.2), (3.2, 6.3)], ease_in=3, pin='start'),
        }),
}


def source_time(anchors, t):
    for (t0, s0), (t1, s1) in zip(anchors, anchors[1:]):
        if t <= t1:
            return s0 + (s1 - s0) * (t - t0) / (t1 - t0)
    return anchors[-1][1]


def smooth(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def use(arm, action):
    arm.animation_data.action = action
    if action is not None and hasattr(arm.animation_data, 'action_slot') and action.slots:
        arm.animation_data.action_slot = action.slots[0]


def load(sources):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    arm = mesh = None
    for index, name in enumerate(sources):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(WORK, name))
        for obj in set(bpy.data.objects) - before:
            keep = index == 0 and (obj.type == 'ARMATURE' or (obj.type == 'MESH' and obj.parent is not None))
            if not keep:
                bpy.data.objects.remove(obj)
            elif obj.type == 'ARMATURE':
                arm = obj
            else:
                mesh = obj
    for track in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(track)
    use(arm, None)
    scene = bpy.context.scene
    scene.render.fps = FPS
    return scene, arm, mesh


def source_fps(action):
    # Meshy clips are authored at 24 fps and imported against the scene rate at import time (24).
    return 24


def pose_at(scene, arm, action, seconds):
    use(arm, action)
    frame = seconds * source_fps(action) * FPS / 24 if False else seconds * 24
    # The importer keyed these clips at 24 fps; the scene now runs at 30, so frames are still 1/24 s apart.
    scene.frame_set(int(frame), subframe=frame - int(frame))
    bpy.context.view_layer.update()


def world(arm, bone, tail=False):
    pb = arm.pose.bones[bone]
    return arm.matrix_world @ (pb.tail if tail else pb.head)


def sockets_now(arm, left, right):
    head = (world(arm, 'Head') + world(arm, 'head_end')) / 2
    def palm(hand):
        # Leaf bones have no meaningful tail, so the palm is taken a little past the wrist along the forearm.
        wrist, elbow = world(arm, hand), world(arm, hand.replace('Hand', 'ForeArm'))
        return wrist + (wrist - elbow) * .35
    points = [head, palm(left), palm(right), world(arm, 'Spine01')]
    # Blender (x, y, z), character facing -Y  ->  scene root space (x, z, y), character facing -Z.
    return [[round(p.x, 5), round(p.z, 5), round(p.y, 5)] for p in points]


def probe(scene, arm, name):
    action = bpy.data.actions[name]
    end = action.frame_range[1] / 24
    print(f'PROBE {name} {end:.3f} s')
    t = 0
    while t <= end + 1e-6:
        pose_at(scene, arm, action, t)
        hips, head = world(arm, 'Hips'), world(arm, 'Head')
        lh, rh = world(arm, 'LeftHand'), world(arm, 'RightHand')
        lf, rf = world(arm, 'LeftFoot'), world(arm, 'RightFoot')
        across = world(arm, 'LeftArm') - world(arm, 'RightArm')
        turn = math.degrees(math.atan2(across.y, across.x))
        print(f'  {t:5.2f}  turn {turn:6.1f}  hips x{hips.x:6.2f} y{hips.y:6.2f} z{hips.z:5.2f}  head z{head.z:5.2f}  handL z{lh.z:5.2f} y{lh.y:6.2f}  handR z{rh.z:5.2f} y{rh.y:6.2f}  feet z{min(lf.z, rf.z):5.2f}')
        t += 1 / 12


def sample(scene, arm, spec, home):
    """Read the pose of every bone at each output frame. Returns frames[i][bone] = (loc, quat, scale)."""
    action = bpy.data.actions[spec['source']]
    count = round(spec['anchors'][-1][0] * FPS)
    hips = arm.pose.bones['Hips']
    frames = []
    for i in range(count + 1):
        pose_at(scene, arm, action, source_time(spec['anchors'], i / FPS))
        m = hips.matrix.copy()
        if i == 0:
            offset = m.translation - home
        if spec['pin'] == 'full':
            # Locomotion is driven by the game, so the hips stay over the entity's origin.
            m.translation.x, m.translation.y = home.x, home.y
        else:
            m.translation.x, m.translation.y = m.translation.x - offset.x, m.translation.y - offset.y
        hips.matrix = m
        frames.append({pb.name: (pb.location.copy(), pb.rotation_quaternion.copy(), pb.scale.copy()) for pb in arm.pose.bones})
    return frames


def mix(a, b, w):
    return (a[0].lerp(b[0], w), a[1].slerp(b[1], w), a[2].lerp(b[2], w))


def finish(frames, spec, idle):
    count = len(frames) - 1
    if spec['loop']:
        # Close the loop: the last quarter drifts onto the first frame.
        span = max(2, count // 4)
        last = frames[count]
        for i in range(count - span, count + 1):
            w = smooth((i - (count - span)) / span)
            for bone, value in frames[i].items():
                first, end = frames[0][bone], last[bone]
                target = (value[0] + first[0] - end[0], (first[1] @ end[1].inverted()) @ value[1], value[2])
                frames[i][bone] = mix(value, target, w)
        frames[count] = dict(frames[0])
    for i in range(spec['ease_in']):
        w = smooth(i / spec['ease_in'])
        frames[i] = {bone: mix(idle[bone], value, w) for bone, value in frames[i].items()}
    for i in range(spec['ease_out']):
        w = smooth(i / spec['ease_out'])
        index = count - i
        frames[index] = {bone: mix(idle[bone], value, w) for bone, value in frames[index].items()}
    return frames


def write_action(arm, name, frames):
    action = bpy.data.actions.new(name)
    arm.animation_data.action = action
    if hasattr(action, 'slots'):
        slot = action.slots.new(id_type='OBJECT', name=arm.name)
        arm.animation_data.action_slot = slot
    previous = {}
    for i, frame in enumerate(frames):
        for pb in arm.pose.bones:
            loc, quat, scale = frame[pb.name]
            if pb.name in previous and previous[pb.name].dot(quat) < 0:
                quat = -quat
            previous[pb.name] = quat
            pb.rotation_quaternion = quat
            pb.keyframe_insert('rotation_quaternion', frame=i)
            if pb.parent is None:
                pb.location = loc
                pb.keyframe_insert('location', frame=i)
    return action


def textures(mesh):
    material = mesh.data.materials[0]
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    found = {}
    for node in nodes:
        if node.type == 'TEX_IMAGE' and node.image:
            targets = {link.to_node.type for link in node.outputs[0].links}
            found['base' if 'BSDF_PRINCIPLED' in targets else 'normal' if 'NORMAL_MAP' in targets else 'orm'] = node
    for key, size in (('base', 1024), ('normal', 1024), ('orm', 512)):
        found[key].image.scale(size, size)
    return material, nodes, links, shader, found


def rgb_to_hsv(rgb):
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    nz = d > 1e-6
    h = np.where(nz & (mx == r), ((g - b) / np.where(nz, d, 1)) % 6, h)
    h = np.where(nz & (mx == g), (b - r) / np.where(nz, d, 1) + 2, h)
    h = np.where(nz & (mx == b), (r - g) / np.where(nz, d, 1) + 4, h)
    return h / 6 % 1, np.where(mx > 1e-6, d / np.where(mx > 1e-6, mx, 1), 0), mx


def hsv_to_rgb(h, s, v):
    i = np.floor(h * 6).astype(int) % 6
    f = h * 6 - np.floor(h * 6)
    p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
    out = np.zeros(h.shape + (3,), dtype=np.float32)
    for k, (r, g, b) in enumerate(((v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q))):
        m = i == k
        out[m] = np.stack([r[m], g[m], b[m]], -1)
    return out


def blur(a, passes=2):
    for _ in range(passes):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
    return a


def pixels(image):
    w, h = image.size
    data = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(h, w, 4)


def new_image(name, data):
    h, w = data.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=False)
    image.pixels.foreach_set(np.ascontiguousarray(data, dtype=np.float32).ravel())
    path = os.path.join(WORK, 'tex', name + '.png')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    return image


def build(name):
    spec = CHARACTERS[name]
    scene, arm, mesh = load(spec['sources'])
    if '--probe' in sys.argv:
        for clip_name in sys.argv[sys.argv.index('--probe') + 1:]:
            probe(scene, arm, clip_name)
        return

    # Size the character so its head sits where the game aims.
    pose_at(scene, arm, bpy.data.actions['Idle'], 0)
    head = (world(arm, 'Head') + world(arm, 'head_end')) / 2
    arm.scale *= spec['head_centre'] / head.z
    bpy.context.view_layer.update()
    home = arm.pose.bones['Hips'].matrix.translation.copy()
    left, right = ('RightHand', 'LeftHand') if world(arm, 'RightHand').x < world(arm, 'LeftHand').x else ('LeftHand', 'RightHand')

    built = {}
    idle = None
    for clip_name, clip_spec in spec['clips'].items():
        frames = sample(scene, arm, clip_spec, home)
        if idle is None:
            idle = frames[0]
        built[clip_name] = finish(frames, clip_spec, idle)
    actions = {clip_name: write_action(arm, clip_name, frames) for clip_name, frames in built.items()}

    table = {}
    for clip_name, action in actions.items():
        use(arm, action)
        rows = []
        for i in range(len(built[clip_name])):
            scene.frame_set(i)
            bpy.context.view_layer.update()
            rows.append(sockets_now(arm, left, right))
        table[clip_name] = rows
        print(f'CLIP {clip_name}: {len(rows) - 1} frames, {(len(rows) - 1) / FPS:.4f} s, head {rows[0][0]}', flush=True)
    if spec['sockets']:
        with open(os.path.join(ROOT, spec['sockets']), 'w', newline='\n') as f:
            f.write('// Written by tools/build_character.py: the Overseer\'s head, screen-left hand, screen-right hand and chest\n'
                    '// for every frame of every clip, in model units, facing -Z, 30 fps.\n'
                    'export const bossSockets: Record<string, number[][][]> = ' + json.dumps(table, separators=(',', ':')) + '\n')

    use(arm, None)
    if spec.get('triangles'):
        # Thin the mesh to the scene's triangle budget. Collapse keeps the UVs and the skin weights.
        mesh.data.calc_loop_triangles()
        before = len(mesh.data.loop_triangles)
        thin = mesh.modifiers.new('Thin', 'DECIMATE')
        thin.ratio = spec['triangles'] / before
        bpy.context.view_layer.objects.active = mesh
        bpy.ops.object.modifier_move_to_index(modifier='Thin', index=0)
        bpy.ops.object.modifier_apply(modifier='Thin')
        mesh.data.calc_loop_triangles()
        print(f'THINNED {before} -> {len(mesh.data.loop_triangles)} triangles', flush=True)
    kept = set(actions.values())
    for old in list(bpy.data.actions):
        if old not in kept:
            bpy.data.actions.remove(old)
    for clip_name, action in actions.items():
        action.name = clip_name
    for clip_name, action in actions.items():
        track = arm.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 0, action)
        if hasattr(strip, 'action_slot') and action.slots:
            strip.action_slot = action.slots[0]
    scene.frame_start, scene.frame_end = 0, max(len(f) for f in built.values())

    material, nodes, links, shader, found = textures(mesh)
    base = pixels(found['base'].image)[..., :3].copy()
    h, s, v = rgb_to_hsv(base)
    distance = np.abs((h - spec['glow_hue'] + .5) % 1 - .5)
    # The glowing trim is the only saturated, bright colour of this hue on the model.
    mask = np.clip((s - .12) / .14, 0, 1) * np.clip((v - .4) / .2, 0, 1) * np.clip((spec['glow_width'] - distance) / .03, 0, 1)
    mask = np.clip(blur(mask) * 1.8, 0, 1)
    print(f'GLOW covers {mask.mean() * 100:.2f}% of the texture', flush=True)
    emissive_node = nodes.new('ShaderNodeTexImage')
    links.new(emissive_node.outputs[0], shader.inputs['Emission Color'])
    shader.inputs['Emission Strength'].default_value = 1

    for variant, hue in spec['variants'].items():
        # Trim is repainted fully saturated, in this variant's hue, so it reads as light and not paint.
        vivid = hsv_to_rgb(np.full_like(h, hue) if hue is not None else h, np.maximum(s, .8), np.maximum(v, .85))
        colour = base * (1 - mask[..., None]) + vivid * mask[..., None]
        tag = f'{name}-{variant or "base"}'
        found['base'].image = new_image(tag + '-colour', np.dstack([colour, np.ones_like(h)]))
        emissive_node.image = new_image(tag + '-glow', np.dstack([vivid * mask[..., None], np.ones_like(h)]))
        bpy.ops.object.select_all(action='DESELECT')
        arm.select_set(True)
        mesh.select_set(True)
        bpy.context.view_layer.objects.active = arm
        out = os.path.join(ROOT, spec['out'].format(variant))
        bpy.ops.export_scene.gltf(
            filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_skins=True,
            export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
            export_optimize_animation_size=False, export_anim_slide_to_zero=True,
            export_image_format='JPEG', export_jpeg_quality=86, export_materials='EXPORT')
        print(f'WROTE {out} {os.path.getsize(out) / 1048576:.2f} MB', flush=True)


if __name__ == '__main__':
    build(sys.argv[sys.argv.index('--') + 1])
