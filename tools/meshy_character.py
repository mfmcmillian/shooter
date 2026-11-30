"""Build a rigged, animated character with the Meshy API: concept image -> model -> rig -> clips.

  MESHY_API_KEY=... python tools/meshy_character.py overseer concept.jpg --polycount 16000 --height 2.6 --actions 0,669,179

Every step's task id is cached in tools/.work/<name>.json, so a re-run resumes instead of paying
again. Outputs land beside it: <name>-model.glb, <name>-rigged.glb, <name>-<tag>.glb. Those are raw
Meshy files; tools/build_character.py turns them into the GLB the scene loads.
"""
import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

API = 'https://api.meshy.ai/openapi'
WORK = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.work')
KEY = os.environ.get('MESHY_API_KEY', '')


def call(method, path, body=None):
    request = urllib.request.Request(API + path, method=method, headers={'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'},
                                     data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return json.loads(response.read())
    except urllib.error.HTTPError as error:
        raise RuntimeError(f'{method} {path} -> {error.code}: {error.read().decode()[:400]}') from None


def wait(path, label, minutes=40):
    deadline, last = time.time() + minutes * 60, -1
    while time.time() < deadline:
        task = call('GET', path)
        if task['status'] == 'SUCCEEDED':
            return task
        if task['status'] in ('FAILED', 'CANCELED'):
            raise RuntimeError(f'{label} {task["status"]}: {task.get("task_error")}')
        if task.get('progress', 0) != last:
            last = task.get('progress', 0)
            print(f'{label}: {task["status"]} {last}%', flush=True)
        time.sleep(10)
    raise RuntimeError(f'{label} timed out')


def download(url, path):
    with urllib.request.urlopen(url, timeout=300) as response, open(path, 'wb') as out:
        out.write(response.read())
    print(f'saved {path} ({os.path.getsize(path) / 1048576:.2f} MB)', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('name')
    parser.add_argument('image')
    parser.add_argument('--polycount', type=int, default=6000)
    parser.add_argument('--height', type=float, default=1.9)
    parser.add_argument('--actions', default='0')
    parser.add_argument('--texture-prompt', default='')
    parser.add_argument('--tag', default='anims', help='output name for this set of actions, to fetch more clips later')
    args = parser.parse_args()
    if not KEY:
        sys.exit('MESHY_API_KEY is not set')
    os.makedirs(WORK, exist_ok=True)
    state_path = os.path.join(WORK, args.name + '.json')
    state = json.load(open(state_path)) if os.path.exists(state_path) else {}

    def save():
        json.dump(state, open(state_path, 'w'), indent=1)

    out = lambda suffix: os.path.join(WORK, f'{args.name}-{suffix}.glb')

    if 'model' not in state:
        with open(args.image, 'rb') as f:
            image = 'data:image/jpeg;base64,' + base64.b64encode(f.read()).decode()
        body = {'image_url': image, 'model_type': 'smart-topology', 'ai_model': 'meshy-t2.5', 'target_polycount': args.polycount,
                'should_texture': True, 'enable_pbr': True, 'pose_mode': 'a-pose', 'target_formats': ['glb']}
        if args.texture_prompt:
            body['texture_prompt'] = args.texture_prompt
        try:
            state['model'] = call('POST', '/v1/image-to-3d', body)['result']
            state['model_kind'] = 'smart-topology'
        except RuntimeError as error:
            # Fall back to the standard generator, decimated to the same budget.
            print('smart topology refused:', error, flush=True)
            body.update({'model_type': 'standard', 'ai_model': 'latest', 'should_remesh': True, 'topology': 'triangle'})
            state['model'] = call('POST', '/v1/image-to-3d', body)['result']
            state['model_kind'] = 'standard'
        save()
    if not os.path.exists(out('model')):
        task = wait('/v1/image-to-3d/' + state['model'], args.name + ' model')
        download(task['model_urls']['glb'], out('model'))

    if 'rig' not in state:
        state['rig'] = call('POST', '/v1/rigging', {'input_task_id': state['model'], 'height_meters': args.height})['result']
        save()
    if not os.path.exists(out('rigged')):
        task = wait('/v1/rigging/' + state['rig'], args.name + ' rig')
        download(task['result']['rigged_character_glb_url'], out('rigged'))

    actions = [int(a) for a in args.actions.split(',')]
    key = 'anim:' + ','.join(map(str, actions))
    if key not in state:
        state[key] = call('POST', '/v1/animations', {'rig_task_id': state['rig'], 'action_ids': actions})['result']
        save()
    if not os.path.exists(out(args.tag)):
        task = wait('/v1/animations/' + state[key], args.name + ' animations')
        result = task['result']
        print('animation result keys:', list(result.keys()), flush=True)
        download(result.get('animation_glb_url') or result['animation_fbx_url'], out(args.tag))
    print('DONE', args.name, flush=True)


if __name__ == '__main__':
    main()
