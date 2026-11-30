"""Make a character readable in a dark room: add a share of its own colour map to its glow map, so
the whole body is lit a little from within and the bright trim stays the brightest thing on it.

  python tools/glb_lift.py <level 0-1> <file.glb> [file.glb ...]

Run it once on a freshly built model: a second run adds the lift again. Needs Pillow.
"""
import io
import json
import struct
import sys

from PIL import Image, ImageChops

level, files = float(sys.argv[1]), sys.argv[2:]
for path in files:
    raw = open(path, 'rb').read()
    size = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + size])
    data = raw[20 + size + 8:]
    views = [bytes(data[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]) for v in doc['bufferViews']]
    picture = lambda texture: doc['images'][doc['textures'][texture]['source']]
    done = set()
    for material in doc['materials']:
        colour, glow = material.get('pbrMetallicRoughness', {}).get('baseColorTexture'), material.get('emissiveTexture')
        if not colour or not glow or glow['index'] in done:
            continue
        done.add(glow['index'])
        target = picture(glow['index'])
        trim = Image.open(io.BytesIO(views[target['bufferView']])).convert('RGB')
        body = Image.open(io.BytesIO(views[picture(colour['index'])['bufferView']])).convert('RGB').resize(trim.size, Image.LANCZOS)
        lifted = ImageChops.add(trim, body.point(lambda v: int(v * level)))
        out = io.BytesIO()
        lifted.save(out, 'JPEG', quality=82, optimize=True)
        views[target['bufferView']] = out.getvalue()
        target['mimeType'] = 'image/jpeg'
    # Pack the buffer again, each view on a four-byte boundary.
    packed = bytearray()
    for view, content in zip(doc['bufferViews'], views):
        packed += b'\0' * (-len(packed) % 4)
        view['byteOffset'], view['byteLength'] = len(packed), len(content)
        packed += content
    packed += b'\0' * (-len(packed) % 4)
    doc['buffers'][0]['byteLength'] = len(packed)
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(text) + 8 + len(packed)))
        f.write(struct.pack('<I4s', len(text), b'JSON') + text)
        f.write(struct.pack('<I4s', len(packed), b'BIN\0') + bytes(packed))
    print('%s: %d glow map(s) lifted by %.2f, %d -> %d bytes' % (path, len(done), level, len(raw), 28 + len(text) + len(packed)))
