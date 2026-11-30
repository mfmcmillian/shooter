"""Generate the procedural particle sprites, HUD textures and space panorama.

Run from the project root:  python3 tools/make_textures.py            (everything)
                             python3 tools/make_textures.py explosion  (only the named ones)
Requires numpy and Pillow. Output is deterministic.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = 'images/'
rng = np.random.default_rng(7)


def grid(size):
    axis = (np.arange(size) + .5) / size * 2 - 1
    return np.meshgrid(axis, axis)


def save_rgba(name, rgb, alpha):
    h, w = alpha.shape
    data = np.zeros((h, w, 4), np.uint8)
    data[..., :3] = np.clip(np.broadcast_to(rgb, (h, w, 3)) * 255, 0, 255)
    data[..., 3] = np.clip(alpha * 255, 0, 255)
    Image.fromarray(data, 'RGBA').save(OUT + name, optimize=True)


def glow(size=128):
    x, y = grid(size)
    r = np.sqrt(x * x + y * y)
    core = np.exp(-(r / .18) ** 2)
    halo = np.clip(1 - r, 0, 1) ** 2.4
    save_rgba('fx-glow.png', 1.0, np.clip(core + halo * .75, 0, 1))


def star(size=128):
    x, y = grid(size)
    r = np.sqrt(x * x + y * y)
    edge = np.clip(1 - r, 0, 1)
    arms = np.exp(-(np.abs(x) / .035) ** 1.3) * np.clip(1 - np.abs(y), 0, 1) ** 2
    arms += np.exp(-(np.abs(y) / .035) ** 1.3) * np.clip(1 - np.abs(x), 0, 1) ** 2
    core = np.exp(-(r / .14) ** 2)
    save_rgba('fx-star.png', 1.0, np.clip((arms + core) * edge ** .4, 0, 1))


def smoke(size=128):
    x, y = grid(size)
    r = np.sqrt(x * x + y * y)
    noise = np.zeros((size, size))
    for octave, weight in ((4, .5), (8, .3), (16, .2)):
        cells = rng.random((octave + 1, octave + 1))
        img = Image.fromarray((cells * 255).astype(np.uint8)).resize((size, size), Image.BICUBIC)
        noise += np.asarray(img) / 255 * weight
    body = np.clip(1 - r, 0, 1) ** 1.3
    alpha = np.clip(body * (.45 + noise * 1.1), 0, 1) * np.clip((1 - r) * 4, 0, 1)
    save_rgba('fx-smoke.png', 1.0, alpha * .9)


def vignette(size=512):
    x, y = grid(size)
    r = np.sqrt((x * .92) ** 2 + (y * .92) ** 2)
    save_rgba('ui-vignette.png', 1.0, np.clip((r - .45) / .75, 0, 1) ** 1.7)


def draw_aa(size, painter, scale=4):
    big = Image.new('L', (size * scale, size * scale), 0)
    painter(ImageDraw.Draw(big), size * scale, scale)
    return np.asarray(big.resize((size, size), Image.LANCZOS)) / 255


def reticle(size=128):
    def paint(d, s, k):
        c = s / 2
        d.ellipse([c - 3 * k, c - 3 * k, c + 3 * k, c + 3 * k], fill=255)
        for a, b in ((14, 30), (-14, -30)):
            d.line([c + a * k, c, c + b * k, c], fill=255, width=4 * k)
            d.line([c, c + a * k, c, c + b * k], fill=255, width=4 * k)
        d.arc([c - 44 * k, c - 44 * k, c + 44 * k, c + 44 * k], 20, 70, fill=200, width=3 * k)
        d.arc([c - 44 * k, c - 44 * k, c + 44 * k, c + 44 * k], 110, 160, fill=200, width=3 * k)
        d.arc([c - 44 * k, c - 44 * k, c + 44 * k, c + 44 * k], 200, 250, fill=200, width=3 * k)
        d.arc([c - 44 * k, c - 44 * k, c + 44 * k, c + 44 * k], 290, 340, fill=200, width=3 * k)
    alpha = draw_aa(size, paint)
    soft = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.2))) / 255
    save_rgba('ui-reticle.png', 1.0, np.clip(alpha + soft * .45, 0, 1))


def hitmarker(size=128):
    def paint(d, s, k):
        c = s / 2
        for sx in (-1, 1):
            for sy in (-1, 1):
                d.line([c + sx * 16 * k, c + sy * 16 * k, c + sx * 38 * k, c + sy * 38 * k], fill=255, width=6 * k)
    alpha = draw_aa(size, paint)
    soft = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.5))) / 255
    save_rgba('ui-hitmarker.png', 1.0, np.clip(alpha + soft * .5, 0, 1))


def periodic_noise(width, height, cells_x, cells_y):
    """Bicubic value noise that wraps horizontally, so the panorama has no seam."""
    cells = rng.random((cells_y + 1, cells_x))
    cells = np.concatenate([cells, cells[:, :3]], axis=1)
    img = Image.fromarray((cells * 255).astype(np.uint8))
    wide = img.resize((int(width * (cells_x + 3) / cells_x), height), Image.BICUBIC)
    return np.asarray(wide)[:, :width] / 255


def space(width=2048, height=1024):
    """Equirectangular 2:1 deep-space sky: violet and green nebulae over a dense star field."""
    cloud = sum(periodic_noise(width, height, 2 ** o, 2 ** (o - 1) + 1) * w for o, w in ((2, .5), (3, .28), (4, .14), (5, .08)))
    wisps = sum(periodic_noise(width, height, 2 ** o, 2 ** (o - 1) + 1) * w for o, w in ((2, .34), (3, .3), (4, .22), (5, .14)))
    cloud = np.clip((cloud - .46) * 3.2, 0, 1) ** 1.5
    wisps = np.clip((wisps - .47) * 2.6, 0, 1) ** 2.2
    lat = np.abs(np.linspace(-1, 1, height))[:, None]
    band = np.clip(1 - lat * 1.15, 0, 1) ** .8
    rgb = np.zeros((height, width, 3))
    rgb += np.array([.012, .010, .028])
    rgb += cloud[..., None] * band[..., None] * np.array([.30, .08, .46])
    rgb += wisps[..., None] * band[..., None] * np.array([.04, .34, .16])
    rgb += (cloud * wisps)[..., None] * np.array([.25, .3, .35])
    stars = np.zeros((height, width))
    count = 5200
    ys = np.arccos(rng.uniform(-1, 1, count)) / np.pi * (height - 1)
    xs = rng.uniform(0, width - 1, count)
    brightness = rng.random(count) ** 5
    np.maximum.at(stars, (ys.astype(int), xs.astype(int)), .35 + brightness * .65)
    big = np.zeros_like(stars)
    pick = brightness > .55
    np.maximum.at(big, (ys[pick].astype(int), xs[pick].astype(int)), 1)
    halo = np.asarray(Image.fromarray((big * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.6))) / 255 * 3.2
    tint = .82 + rng.random((height, width, 3)) * .18
    rgb += (stars + np.clip(halo, 0, 1))[..., None] * tint
    Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8), 'RGB').save(OUT + 'sky-deep-space.jpg', quality=86)


def explosion(tiles=4, cell=256):
    """A 4x4 fireball flip-book, read left to right, top to bottom, for the particle sprite-sheet animation.

    Each frame is a ball of turbulence whose edge grows while its heat drains: white core, orange
    body, red rim, then thin smoke. Drawn on black for additive blending, with alpha for the rest."""
    local = np.random.default_rng(23)
    frames = tiles * tiles
    x, y = grid(cell)
    r = np.sqrt(x * x + y * y)
    angle = np.arctan2(y, x)

    def field(cells):
        small = Image.fromarray((local.random((cells, cells)) * 255).astype(np.uint8))
        return np.asarray(small.resize((cell, cell), Image.BICUBIC)) / 255

    # Two noise sets, cross-faded over the clip, so the fire churns instead of scaling a still image.
    octaves = ((4, .5), (8, .28), (16, .14), (32, .08))
    a = sum(field(c) * w for c, w in octaves)
    b = sum(field(c) * w for c, w in octaves)
    rays = .5 + .5 * np.sin(angle * 9 + field(4) * 6)
    sheet = np.zeros((cell * tiles, cell * tiles, 4))
    for i in range(frames):
        t = i / (frames - 1)
        noise = a * (1 - t) + b * t
        radius = .16 + .74 * (1 - (1 - t) ** 2.6)
        body = np.clip(1 - r / radius + (noise - .5) * (.9 + .9 * t), 0, 1)
        heat = body * (1 - t) ** 1.35 * 1.5 + np.exp(-(r / (.3 * radius + .02)) ** 2) * (1 - t) ** 3 * 1.2
        # The first frames carry a spiked flash.
        heat += np.clip(1 - r / (.95 * (1 - t * 3)), 0, 1) ** 2 * rays * max(0, 1 - t * 3.5) * 1.4 if t < .3 else 0
        heat = np.clip(heat, 0, 1.6)
        rgb = np.stack([np.clip(heat * 1.9, 0, 1), np.clip(heat * 1.9 - .55, 0, 1), np.clip(heat * 2.2 - 1.35, 0, 1)], -1)
        smoke_part = np.clip(body - heat, 0, 1)[..., None] * np.array([.16, .13, .12]) * (1 - t * .6)
        rgb = np.clip(rgb + smoke_part, 0, 1)
        alpha = np.clip(body * 2.4, 0, 1) * np.clip((1 - t) * 3.2, 0, 1)
        edge = np.clip((1 - r) * 8, 0, 1)
        row, col = divmod(i, tiles)
        sheet[row * cell:(row + 1) * cell, col * cell:(col + 1) * cell, :3] = rgb * (alpha * edge)[..., None]
        sheet[row * cell:(row + 1) * cell, col * cell:(col + 1) * cell, 3] = alpha * edge
    Image.fromarray((np.clip(sheet, 0, 1) * 255).astype(np.uint8), 'RGBA').save(OUT + 'fx-explosion.png', optimize=True)


def icons(size=128):
    """White glyphs for the touch buttons; the HUD tints them."""
    def reload(d, s, k):
        c, r, w = s / 2, 34 * k, 11 * k
        d.arc([c - r, c - r, c + r, c + r], 40, 320, fill=255, width=w)
        # arrow head at the open end of the ring, pointing along the turn
        import math
        a = math.radians(320)
        x, y = c + (r - w / 2) * math.cos(a), c + (r - w / 2) * math.sin(a)
        d.polygon([(x - 19 * k, y - 6 * k), (x + 17 * k, y - 15 * k), (x + 6 * k, y + 21 * k)], fill=255)
    def pause(d, s, k):
        for x in (38, 74):
            d.rounded_rectangle([x * k, 30 * k, (x + 17) * k, 98 * k], radius=4 * k, fill=255)
    for name, painter in (('reload', reload), ('pause', pause)):
        save_rgba(f'ui-icon-{name}.png', 1.0, draw_aa(size, painter))


if __name__ == '__main__':
    import sys
    makers = dict(glow=glow, star=star, smoke=smoke, vignette=vignette, reticle=reticle, hitmarker=hitmarker, icons=icons, space=space, explosion=explosion)
    for name in sys.argv[1:] or makers:
        makers[name]()
    print('textures written to', OUT)
