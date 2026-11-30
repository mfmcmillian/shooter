"""Cut the HUD art out of its source paintings and slice it so it can be stretched.

  python tools/make_ui_kit.py            writes images/ui-*.png and src/ui-kit.ts
  python tools/make_ui_kit.py --sheet    also writes tools/.work/ui-kit-sheet.png, the pieces over a bright card

The sources are in tools/ui-kit/: each is one element painted front-on over black. This script
finds the element, gives it an alpha channel, and cuts it into pieces:

  plate, frame, tube   left cap, one-column middle, right cap. The HUD draws the caps at their own
                       shape and stretches the middle, so a button can be any width.
  panel                four corners, four one-pixel-thick edges. The HUD stretches the edges and
                       fills the middle with a flat colour, so a panel can be any size.

Nothing is nine-sliced by the client: the mobile client tiles nine-slices instead of stretching them.
The proportions the HUD needs to put the pieces together are written to src/ui-kit.ts.
"""
import colorsys
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'tools', 'ui-kit')
OUT = os.path.join(ROOT, 'images')
written = {}


def load(name):
    return np.asarray(Image.open(os.path.join(SRC, name + '.jpg')).convert('RGB')).astype(np.float64) / 255


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def cutout(rgb, floor=.06, glow=False, seal=0):
    """RGBA from a painting over black: whatever dark area touches the border is background.

    `seal` closes gaps that many pixels wide first, so dark backing between bright parts stays in.
    """
    lum = rgb.max(axis=2)
    labels, _ = ndimage.label(lum < floor)
    edge = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    solid = ndimage.binary_opening(~np.isin(labels, edge[edge > 0]), iterations=2)
    if seal:
        # Only across the rows the element is wide in, so a thin part above them keeps its own outline.
        closed = ndimage.binary_closing(np.pad(solid, seal), structure=np.ones((seal, seal)))[seal:-seal, seal:-seal]
        wide = solid.sum(axis=1) > .45 * solid.any(axis=0).sum()
        solid = np.where(wide[:, None], closed, solid)
    solid = ndimage.binary_fill_holes(solid)
    alpha = np.clip((ndimage.gaussian_filter(solid.astype(np.float64), .8) - .3) / .5, 0, 1)
    if glow:
        # Light that spills onto the background (a beam, a halo) is kept as colour with partial alpha.
        spill = np.clip((lum - floor) / .3, 0, 1)
        lit = np.clip(rgb / np.maximum(spill[..., None], .05), 0, 1)
        rgb = np.where(solid[..., None], rgb, lit)
        alpha = np.maximum(alpha, spill)
    return np.dstack([rgb, alpha])


def crop(rgba, level=.5, pad=1):
    ys, xs = np.where(rgba[..., 3] > level)
    return rgba[max(0, ys.min() - pad):ys.max() + 1 + pad, max(0, xs.min() - pad):xs.max() + 1 + pad]


def pieces(rgba):
    """The separate elements in a sheet, left to right."""
    labels, n = ndimage.label(ndimage.binary_dilation(rgba[..., 3] > .5, iterations=4))
    boxes = [b for b in ndimage.find_objects(labels) if (b[0].stop - b[0].start) * (b[1].stop - b[1].start) > 4000]
    return [rgba[b] for b in sorted(boxes, key=lambda b: b[1].start)]


def save(name, rgba, height=None, width=None):
    image = Image.fromarray((np.clip(rgba, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA')
    if height is not None or width is not None:
        w = width if width is not None else max(1, round(image.width * height / image.height))
        h = height if height is not None else max(1, round(image.height * width / image.width))
        image = image.resize((w, h), Image.LANCZOS)
    image.save(os.path.join(OUT, name + '.png'), optimize=True)
    written[name] = image
    return image


def recolour(rgba, hue, lo=.17, hi=.45):
    """Turn the green energy another colour and leave the metal and the violet lights alone."""
    out = rgba.copy()
    flat = out[..., :3].reshape(-1, 3)
    for i, (r, g, b) in enumerate(flat):
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        if lo < h < hi and s > .25:
            flat[i] = colorsys.hsv_to_rgb(hue, min(1, s * 1.02), v)
    return out


def three(name, rgba, height, cap=.4, blend=.45):
    """Left cap, middle column, right cap. The caps fade into the middle's profile so no seam shows."""
    w = rgba.shape[1]
    c = int(w * cap)
    middle = rgba[:, int(w * .42):int(w * .58)].mean(axis=1, keepdims=True)
    n = int(c * blend)
    ramp = smooth(np.linspace(0, 1, n))[None, :, None]
    left, right = rgba[:, :c].copy(), rgba[:, w - c:].copy()
    left[:, c - n:] = left[:, c - n:] * (1 - ramp) + middle * ramp
    right[:, :n] = right[:, :n] * ramp[:, ::-1] + middle * (1 - ramp[:, ::-1])
    save(f'{name}-l', left, height=height)
    save(f'{name}-r', right, height=height)
    save(f'{name}-m', np.repeat(middle, 8, axis=1), height=height, width=8)
    return c / rgba.shape[0]


def plates():
    green = crop(cutout(load('btn-primary')))
    cap = three('ui-plate-green', green, 200)
    three('ui-plate-red', recolour(green, .985), 200)
    three('ui-frame', crop(cutout(load('btn-secondary'))), 200)
    return cap


def tube():
    """The bar housing, with its channel cut open so a fill drawn under it shows through the glass."""
    art = crop(cutout(load('bar')))
    h, w = art.shape[:2]
    lum = art[..., :3].max(axis=2)
    # The glass is the big black area in the middle. Thin black seams in the frame join it, so they
    # are opened away, and then each column is carried up through the reflection along its top edge.
    labels, _ = ndimage.label(lum < .05)
    body = ndimage.binary_opening(labels == labels[h * 2 // 3, w // 2], structure=np.ones((25, 25)))
    labels, _ = ndimage.label(body)
    channel = ndimage.binary_fill_holes(labels == labels[h * 2 // 3, w // 2])
    tops = {}
    for x in np.where(channel.any(axis=0))[0]:
        y = top = int(np.argmax(channel[:, x]))
        while y > top - h // 6 and lum[y - 1, x] < .05:
            y -= 1
        while y > top - h // 6 and lum[y - 1, x] >= .05:
            y -= 1
        tops[x] = y
    # The reflection is a straight band with cut corners, so each column's top is smoothed over its neighbours.
    xs = sorted(tops)
    level = ndimage.median_filter(np.array([tops[x] for x in xs]), size=31, mode='nearest')
    for x, y in zip(xs, level):
        channel[y:int(np.argmax(channel[:, x])) + 1, x] = True
    ys, xs = np.where(channel)
    inset = dict(left=xs.min() / h, right=(w - 1 - xs.max()) / h, top=ys.min() / h, bottom=(h - 1 - ys.max()) / h)
    # The channel is cut clean through: the HUD draws the glass's reflection itself, over the fill.
    art[..., 3] *= 1 - ndimage.gaussian_filter(channel.astype(np.float64), 1.2)
    cap = three('ui-tube', art, 128)
    return cap, inset


def panel():
    art = crop(cutout(load('panel')))
    h, w = art.shape[:2]
    cw, ch = int(w * .44), int(h * .46)
    glass = np.append(np.median(art[int(h * .45):int(h * .55), int(w * .45):int(w * .55), :3].reshape(-1, 3), axis=0), 1)
    cols, rows = slice(int(w * .46), int(w * .54)), slice(int(h * .47), int(h * .53))
    # Each edge's profile runs from the frame's outside to the glass, and ends in the plain glass colour.
    into = lambda n: smooth((np.arange(n) / n - .75) / .25)[:, None]
    top = art[:ch, cols].mean(axis=1)
    top = top * (1 - into(ch)) + glass * into(ch)
    bottom = art[h - ch:, cols].mean(axis=1)[::-1]
    bottom = bottom * (1 - into(ch)) + glass * into(ch)
    left = art[rows, :cw].mean(axis=0)
    left = left * (1 - into(cw)) + glass * into(cw)
    right = art[rows, w - cw:].mean(axis=0)[::-1]
    right = right * (1 - into(cw)) + glass * into(cw)
    wx = smooth((np.arange(cw) / cw - .82) / .18)[None, :, None]
    wy = smooth((np.arange(ch) / ch - .84) / .16)[:, None, None]

    def corner(block, across, down):
        # `block` has its outside corner at the top left. Towards its inner edges it becomes the two
        # edge profiles, and where they meet, plain glass.
        return block * (1 - wx) * (1 - wy) + across[:, None, :] * wx * (1 - wy) + down[None, :, :] * wy * (1 - wx) + glass * wx * wy

    height = 192
    save('ui-panel-tl', corner(art[:ch, :cw], top, left), height=height)
    save('ui-panel-tr', corner(art[:ch, w - cw:][:, ::-1], top, right)[:, ::-1], height=height)
    save('ui-panel-bl', corner(art[h - ch:, :cw][::-1], bottom, left)[::-1], height=height)
    save('ui-panel-br', corner(art[h - ch:, w - cw:][::-1, ::-1], bottom, right)[::-1, ::-1], height=height)
    width = round(cw * height / ch)
    save('ui-panel-t', np.repeat(top[:, None, :], 8, axis=1), height=height, width=8)
    save('ui-panel-b', np.repeat(bottom[::-1][:, None, :], 8, axis=1), height=height, width=8)
    save('ui-panel-l', np.repeat(left[None, :, :], 8, axis=0), height=8, width=width)
    save('ui-panel-r', np.repeat(right[::-1][None, :, :], 8, axis=0), height=8, width=width)
    save('ui-panel-c', np.tile(glass, (8, 8, 1)))
    return cw / ch, glass[:3]


def icons():
    cell = crop(pieces(cutout(load('icons')))[0])
    save('ui-cell', cell, height=112)
    solo, coop = pieces(cutout(load('emblems')))
    save('ui-emblem-solo', crop(solo), height=224)
    save('ui-emblem-coop', crop(coop), height=224)
    return cell.shape[1] / cell.shape[0]


def washes():
    """Two plain gradients: the dark wash behind the menu column, and the sheen on a bar's fill."""
    t = smooth(np.linspace(0, 1, 128))
    scrim = np.ones((4, 128, 4))
    scrim[..., 3] = t[None, :]
    save('ui-scrim', scrim)
    y = np.linspace(0, 1, 32)
    sheen = np.interp(y, [0, .18, .45, 1], [.82, 1, .86, .62])
    fill = np.ones((32, 4, 4))
    fill[..., :3] = sheen[:, None, None]
    save('ui-fill', fill)


def logo():
    rgb = load('logo')
    art = crop(cutout(rgb, floor=.03, glow=True, seal=41), level=.06, pad=4)
    image = save('ui-logo', art, width=900)
    return image.width / image.height


def sheet():
    """Everything over a bright card and a dark one, to check the cut-outs by eye."""
    names = sorted(written)
    width = 1500
    rows, x, y, line = [], 20, 20, 0
    for name in names:
        im = written[name]
        if im.width < 16:
            im = im.resize((60, im.height))
        if im.height < 16:
            im = im.resize((im.width, 60))
        if x + im.width + 20 > width:
            x, y, line = 20, y + line + 30, 0
        rows.append((name, im, x, y))
        x, line = x + im.width + 20, max(line, im.height)
    card = Image.new('RGBA', (width, y + line + 40), (150, 200, 235, 255))
    dark = Image.new('RGBA', card.size, (16, 20, 30, 255))
    for target in (card, dark):
        for name, im, px, py in rows:
            target.alpha_composite(im, (px, py))
    both = Image.new('RGBA', (width, card.height * 2))
    both.paste(card, (0, 0))
    both.paste(dark, (0, card.height))
    both.convert('RGB').save(os.path.join(ROOT, 'tools', '.work', 'ui-kit-sheet.png'))


if __name__ == '__main__':
    cap = plates()
    tube_cap, inset = tube()
    corner, glass = panel()
    cell = icons()
    wordmark = logo()
    washes()
    r3 = lambda v: f'{v:.3f}'.rstrip('0').rstrip('.')
    lines = [
        '// Written by tools/make_ui_kit.py. Do not edit: change the tool and run it again.',
        '// The proportions of the HUD art in images/ui-*.png, which the HUD needs to put the pieces together.',
        'export const UI_KIT = {',
        '  /** Width of a button cap (ui-plate-*, ui-frame-*), as a multiple of its height. */',
        f'  plateCap: {r3(cap)},',
        '  /** The bar housing (ui-tube-*): its cap, and how far in its open channel starts, all as multiples of its height. */',
        f'  tube: {{ cap: {r3(tube_cap)}, left: {r3(inset["left"])}, right: {r3(inset["right"])}, top: {r3(inset["top"])}, bottom: {r3(inset["bottom"])} }},',
        '  /** Width of a panel corner (ui-panel-*), as a multiple of its height, and the colour of the glass that fills a panel. */',
        f'  panelCorner: {r3(corner)},',
        f'  glass: {{ r: {r3(glass[0])}, g: {r3(glass[1])}, b: {r3(glass[2])} }},',
        '  /** Width over height of the wordmark (ui-logo) and of one energy cell (ui-cell). */',
        f'  logo: {r3(wordmark)},',
        f'  cell: {r3(cell)}',
        '}',
        ''
    ]
    with open(os.path.join(ROOT, 'src', 'ui-kit.ts'), 'w', newline='\n') as f:
        f.write('\n'.join(lines))
    if '--sheet' in sys.argv:
        sheet()
    total = sum(os.path.getsize(os.path.join(OUT, n + '.png')) for n in written)
    print(f'{len(written)} pieces, {total // 1024} KB, written to {OUT}; proportions in src/ui-kit.ts')
