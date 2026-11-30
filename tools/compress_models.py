"""Re-encode the opaque PNG textures embedded in shipped models as JPEG.

  python3 tools/compress_models.py          # report only
  python3 tools/compress_models.py --write  # rewrite the models in place

The models carry 1024 px RGB textures as PNG, which is most of the scene's download. The client
converts every texture to a GPU format anyway, so a high-quality JPEG source costs nothing visible
and cuts the files to a fraction. Textures with an alpha channel are left alone, as is everything
that is not an image: geometry, skins and animation are copied byte for byte and verified.

Requires Pillow and numpy.
"""
import hashlib
import io
import json
import struct
import subprocess
import sys

import numpy as np
from PIL import Image

MIN_BYTES = 120 * 1024
COLOR_QUALITY, NORMAL_QUALITY = 90, 95


def read_glb(path):
    data = open(path, 'rb').read()
    magic, version, _ = struct.unpack('<4sII', data[:12])
    assert magic == b'glTF' and version == 2, path
    json_len = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + json_len])
    bin_start = 20 + json_len
    bin_len, bin_type = struct.unpack('<I4s', data[bin_start:bin_start + 8])
    assert bin_type == b'BIN\x00', path
    return doc, data[bin_start + 8:bin_start + 8 + bin_len]


def view_bytes(doc, blob, index):
    view = doc['bufferViews'][index]
    start = view.get('byteOffset', 0)
    return blob[start:start + view['byteLength']]


def write_glb(path, doc, chunks):
    blob = bytearray()
    for index, chunk in enumerate(chunks):
        while len(blob) % 4:
            blob.append(0)
        doc['bufferViews'][index]['byteOffset'] = len(blob)
        doc['bufferViews'][index]['byteLength'] = len(chunk)
        blob += chunk
    while len(blob) % 4:
        blob.append(0)
    doc['buffers'][0]['byteLength'] = len(blob)
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(blob)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(text), b'JSON'))
        f.write(text)
        f.write(struct.pack('<I4s', len(blob), b'BIN\x00'))
        f.write(blob)


def normal_images(doc):
    found = set()
    for material in doc.get('materials', []):
        slot = material.get('normalTexture')
        if slot is not None:
            found.add(doc['textures'][slot['index']]['source'])
    return found


def psnr(a, b):
    error = np.mean((np.asarray(a, dtype=np.float64) - np.asarray(b, dtype=np.float64)) ** 2)
    return 99.0 if error == 0 else 10 * np.log10(255 ** 2 / error)


def compress(path, write):
    doc, blob = read_glb(path)
    assert len(doc['buffers']) == 1 and 'uri' not in doc['buffers'][0], path
    chunks = [view_bytes(doc, blob, i) for i in range(len(doc['bufferViews']))]
    image_views = {image['bufferView'] for image in doc.get('images', []) if 'bufferView' in image}
    untouched = hashlib.sha256(b''.join(c for i, c in enumerate(chunks) if i not in image_views)).hexdigest()
    normals = normal_images(doc)
    before = sum(len(c) for c in chunks)
    notes = []
    for index, image in enumerate(doc.get('images', [])):
        if image.get('mimeType') != 'image/png' or 'bufferView' not in image:
            continue
        raw = chunks[image['bufferView']]
        picture = Image.open(io.BytesIO(raw))
        if picture.mode != 'RGB' or len(raw) < MIN_BYTES:
            continue
        out = io.BytesIO()
        quality = NORMAL_QUALITY if index in normals else COLOR_QUALITY
        picture.save(out, 'JPEG', quality=quality, optimize=True, subsampling=0 if index in normals else 2)
        packed = out.getvalue()
        notes.append(f'{len(raw) // 1024}->{len(packed) // 1024} KB, {psnr(picture, Image.open(io.BytesIO(packed))):.1f} dB')
        chunks[image['bufferView']] = packed
        image['mimeType'] = 'image/jpeg'
    after = sum(len(c) for c in chunks)
    if not notes:
        return 0
    print(f'{path}: {before // 1024} -> {after // 1024} KB  [{"; ".join(notes)}]')
    if write:
        write_glb(path, doc, chunks)
        check, check_blob = read_glb(path)
        kept = hashlib.sha256(b''.join(view_bytes(check, check_blob, i) for i in range(len(check['bufferViews'])) if i not in image_views)).hexdigest()
        assert kept == untouched, f'{path}: geometry or animation data changed'
        for image in check.get('images', []):
            Image.open(io.BytesIO(view_bytes(check, check_blob, image['bufferView']))).verify()
    return before - after


def shipped_models():
    ignored = set(subprocess.run(['git', 'ls-files', '-c', '-o', '-i', '--exclude-from=.dclignore'], capture_output=True, text=True, check=True).stdout.split('\n'))
    listed = subprocess.run(['git', 'ls-files', '-c', '-o', '--exclude-standard', 'models'], capture_output=True, text=True, check=True).stdout.split('\n')
    return sorted(f for f in listed if f.endswith('.glb') and f not in ignored)


if __name__ == '__main__':
    write = '--write' in sys.argv
    saved = sum(compress(path, write) for path in shipped_models())
    print(f'{"saved" if write else "would save"} {saved / 1e6:.1f} MB')
