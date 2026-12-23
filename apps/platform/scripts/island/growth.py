"""岛跟着全家长: paints what training grows on the island map, in the map's own watercolour.

The orchard comes into blossom (levels 1-4) and the lighthouse gets taller (levels 0-4). Everything is derived from
public/web-v1/game/island.png: the crowns are recoloured along their own light and shade and then get drawn blossoms, the
tower is rebuilt storey by storey from its own wall.

    python -X utf8 scripts/island/growth.py

Writes public/web-v1/game/growth/map/*.webp (layers that lie exactly on the map) and growth/*.webp (small pictures for 今日).
"""
from __future__ import annotations

import math
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
GAME = ROOT / "public/web-v1/game"
OUT = GAME / "growth"
MAP = Image.open(GAME / "island.png").convert("RGB")

# ---- shared ----


def smooth(low: float, high: float, value: np.ndarray) -> np.ndarray:
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def noise(size: tuple[int, int], grain: float, seed: int) -> np.ndarray:
    """Soft blotches between 0 and 1."""
    rng = np.random.default_rng(seed)
    width, height = size
    small = rng.random((max(2, math.ceil(height / grain)), max(2, math.ceil(width / grain))))
    image = Image.fromarray((small * 255).astype(np.uint8)).resize(size, Image.BICUBIC)
    return np.asarray(image, dtype=np.float32) / 255


def blur(mask: np.ndarray, radius: float) -> np.ndarray:
    return np.asarray(Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32) / 255


def layer(original: np.ndarray, painted: np.ndarray, extra_alpha: np.ndarray | None = None) -> Image.Image:
    """Only what differs from the map, with soft edges."""
    changed = (np.abs(painted - original).max(axis=2) > 2.5).astype(np.float32)
    alpha = np.clip(blur(changed, 2.2) * 2.4, 0, 1)
    if extra_alpha is not None:
        alpha = alpha * extra_alpha
    return Image.fromarray(np.dstack([np.clip(painted, 0, 255), alpha * 255]).astype(np.uint8), "RGBA")


# ---- orchard ----

ORCHARD = (1060, 500, 1620, 870)  # left, top, right, bottom on the map
# centre and radii of the five crowns; later ones stand in front
CROWNS = {"back-left": (1266, 626, 62, 54), "back-right": (1379, 598, 69, 58), "right": (1486, 645, 75, 61), "left": (1166, 681, 75, 62), "front": (1331, 700, 88, 64)}
BLOOM = {
    1: {"front": 0.4},
    2: {"front": 0.86, "left": 0.42},
    3: {"front": 0.94, "left": 0.92, "right": 0.86, "back-right": 0.42, "back-left": 0.36},
    4: {name: 0.96 for name in CROWNS},
}
RAMP = [(0.0, (150, 78, 104)), (0.22, (196, 112, 138)), (0.45, (229, 156, 176)), (0.7, (247, 199, 209)), (0.88, (253, 226, 230)), (1.0, (255, 245, 244))]


def ramp(t: np.ndarray) -> np.ndarray:
    stops = [stop for stop, _ in RAMP]
    return np.dstack([np.interp(t, stops, [color[channel] for _, color in RAMP]) for channel in range(3)])


def tint(t: float) -> tuple[int, int, int]:
    return tuple(int(value) for value in ramp(np.array([[min(1.0, max(0.0, t))]]))[0, 0])


def crown_edge(light: np.ndarray, cx: float, cy: float, rx: float, ry: float) -> np.ndarray:
    """How far the drawn, scalloped outline is from the middle, for 720 directions (1 = the ellipse)."""
    height, width = light.shape
    reach = np.linspace(0.88, 1.09, 43)
    edge = np.empty(720)
    for step in range(720):
        angle = step * math.tau / 720
        xs = np.clip(cx + math.cos(angle) * rx * reach, 0, width - 1).astype(int)
        ys = np.clip(cy + math.sin(angle) * ry * reach, 0, height - 1).astype(int)
        # The line is the darkest place near the ellipse; ties go to the ellipse itself.
        edge[step] = reach[np.argmin(light[ys, xs] + 0.35 * np.abs(reach - 1))]
    wrapped = np.concatenate([edge[-10:], edge, edge[:10]])
    return np.array([np.median(wrapped[i : i + 21]) for i in range(720)])


def flower(draw: ImageDraw.ImageDraw, x: float, y: float, radius: float, turn: float, warm: float) -> None:
    """One small five-petal flower with the thin brown line of the map."""
    petal = (255, round(249 - 26 * warm), round(248 - 18 * warm), 255)
    for grow, color in ((1.0, (150, 84, 102, 215)), (0.8, petal)):
        for index in range(5):
            angle = turn + index * math.tau / 5
            cx, cy = x + math.cos(angle) * radius * 0.54, y + math.sin(angle) * radius * 0.54
            size = radius * 0.5 * grow
            draw.ellipse([cx - size, cy - size, cx + size, cy + size], fill=color)
    size = radius * 0.24
    draw.ellipse([x - size, y - size, x + size, y + size], fill=(240, 176, 74, 255))


def orchard(level: int) -> np.ndarray:
    left, top, right, bottom = ORCHARD
    original = np.asarray(MAP.crop(ORCHARD), dtype=np.float32)
    if level == 0:
        return original
    height, width = original.shape[:2]
    light = original @ np.array([0.299, 0.587, 0.114], dtype=np.float32) / 255
    ys, xs = np.mgrid[0:height, 0:width].astype(np.float32)
    owner = np.full((height, width), "", dtype=object)
    depth = np.zeros((height, width), dtype=np.float32)
    for name, (cx, cy, rx, ry) in CROWNS.items():
        dx, dy = (xs - (cx - left)) / rx, (ys - (cy - top)) / ry
        edge = crown_edge(light, cx - left, cy - top, rx, ry)[((np.arctan2(dy, dx) % math.tau) / math.tau * 720).astype(int) % 720]
        inside = edge - np.hypot(dx, dy)
        owner[inside > 0] = name
        depth = np.where(inside > 0, inside, depth)
    calm = blur(light, 6)
    tone = np.clip(0.06 + 0.9 * smooth(0.2, 0.68, calm), 0, 1)
    ink = 1 - smooth(0.16, 0.3, light)
    petals = ramp(np.clip(tone - 0.1 + 1.5 * (light - blur(light, 3)), 0, 1))
    petals = petals * (1 - ink[..., None]) + (original * 0.5 + np.array([84, 34, 48]) * 0.5) * ink[..., None]
    patches = 0.6 * noise((width, height), 20, 11) + 0.4 * noise((width, height), 8, 12)
    patches = (np.argsort(np.argsort(patches.ravel())).reshape(patches.shape) / patches.size).astype(np.float32)
    painted = original.copy()
    scale = 4
    dabs = Image.new("RGBA", (width * scale, height * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(dabs, "RGBA")
    rng = random.Random(20261223)
    for name, amount in BLOOM[level].items():
        cx, cy, rx, ry = CROWNS[name]
        area = rx * ry / (75 * 62)
        mine = (owner == name).astype(np.float32)
        cover = smooth(-0.04, 0.12, amount - patches) * mine
        painted = painted * (1 - 0.8 * cover[..., None]) + petals * 0.8 * cover[..., None]
        # Many small dabs of the brush, dark ones first, light ones on top: a crown made of blossom, not a painted ball.
        marks = []
        for _ in range(round(1500 * area)):
            angle, reach = rng.random() * math.tau, math.sqrt(rng.random()) * 1.02
            x, y = cx - left + math.cos(angle) * rx * reach, cy - top + math.sin(angle) * ry * reach
            row, column = int(y), int(x)
            if not (0 <= row < height and 0 <= column < width) or owner[row, column] != name or depth[row, column] < 0.02 or rng.random() > cover[row, column]:
                continue
            marks.append((float(tone[row, column]) + rng.uniform(-0.3, 0.26), x, y, rng.uniform(1.7, 4.3)))
        for value, x, y, radius in sorted(marks):
            r = radius * scale
            wide = r * rng.uniform(0.85, 1.25)
            color = tint(value)
            draw.ellipse([x * scale - wide, y * scale - r, x * scale + wide, y * scale + r], fill=(*tint(value - 0.2), 120))
            draw.ellipse([x * scale - wide * 0.84, y * scale - r * 0.88, x * scale + wide * 0.8, y * scale + r * 0.76], fill=(*color, 205))
        placed: list[tuple[float, float, float]] = []
        for _ in range(3000):
            if len(placed) >= round(17 * amount * area):
                break
            angle, reach = rng.random() * math.tau, math.sqrt(rng.random()) * 0.9
            x, y = cx - left + math.cos(angle) * rx * reach, cy - top + math.sin(angle) * ry * reach
            row, column = int(y), int(x)
            radius = rng.uniform(4.4, 6.2)
            if owner[row, column] != name or cover[row, column] < 0.7 or depth[row, column] < 0.09 or any(math.hypot(x - px, y - py) < 15 for px, py, _ in placed):
                continue
            placed.append((x, y, radius))
            flower(draw, x * scale, y * scale, radius * scale, rng.random() * math.tau, rng.random())
    if level >= 2:
        # Petals on the grass under the trees.
        for _ in range({2: 40, 3: 130, 4: 300}[level]):
            name = rng.choice(list(BLOOM[level]))
            cx, cy, rx, ry = CROWNS[name]
            x, y = cx - left + rng.gauss(0, 0.62) * rx, cy - top + ry * (1.02 + abs(rng.gauss(0, 0.34)))
            if not (0 <= int(y) < height and 0 <= int(x) < width) or owner[int(y), int(x)]:
                continue
            r, g, b = original[int(y), int(x)]
            if not (g > r - 6 and g > b + 22 and g > 104):
                continue
            size = rng.uniform(1.5, 2.6) * scale
            draw.ellipse([x * scale - size, y * scale - size * 0.55, x * scale + size, y * scale + size * 0.55], fill=(255, rng.randint(200, 234), rng.randint(208, 234), 245))
    small = np.asarray(dabs.resize((width, height), Image.LANCZOS), dtype=np.float32)
    alpha = small[..., 3:] / 255
    return painted * (1 - alpha) + small[..., :3] * alpha


# ---- lighthouse ----

TOWER = (2900, 0, 3240, 600)
WALL_TOP = 312  # under the gallery on the map
JOIN = 470  # below this line the tower stays as it is painted
TOPS = [440, 385, 324, 272, 220]  # where the wall ends at each level
HEAD = [(616, 140), (628, 140), (628, 190), (643, 204), (642, 226), (670, 239), (694, 267), (711, 293), (711, 308), (700, 321), (700, 381), (721, 387), (721, 402), (750, 426), (751, 492), (741, 507), (725, 520), (722, 552), (523, 552), (521, 520), (505, 507), (495, 492), (497, 423), (527, 401), (527, 384), (547, 377), (547, 321), (537, 307), (537, 293), (550, 267), (576, 239), (604, 226), (603, 204), (616, 190)]


def wall(y: np.ndarray | float) -> tuple[np.ndarray, np.ndarray]:
    """Left and right edge of the tower at a height of the map; higher up it goes on narrowing."""
    down = (np.asarray(y, dtype=np.float32) - WALL_TOP) / 220
    return 3023.5 - 15 * down, 3119 + 12 * down


def sea(original: np.ndarray) -> np.ndarray:
    """The water behind the tower: colours carried over from both sides, brush texture from the open sea."""
    left, top = TOWER[:2]
    height, width = original.shape[:2]
    plate = original.copy()
    rows = np.arange(0, JOIN + 10)
    a, b = 2994 - left, 3146 - left
    west = original[rows, a - 8 : a + 8].mean(axis=1)
    east = original[rows, b - 6 : b + 14].mean(axis=1)
    east[392:] = east[380:392].mean(axis=0) + (west[392:] - west[380:392].mean(axis=0))
    kernel = np.hanning(33) / np.hanning(33).sum()
    for side in (west, east):
        padded = np.pad(side, ((16, 16), (0, 0)), mode="edge")
        side[:] = np.stack([np.convolve(padded[:, channel], kernel, mode="valid") for channel in range(3)], axis=1)
    water = np.asarray(MAP.crop((3150, 20, 3150 + (b - a), 380)), dtype=np.float32)
    calm = np.dstack([blur(water[..., channel] / 255, 9) * 255 for channel in range(3)])
    grain = water - calm
    grain = np.concatenate([grain, grain[::-1]])[: len(rows)]
    share = np.linspace(0, 1, b - a, dtype=np.float32)[None, :, None]
    filled = west[:, None] * (1 - share) + east[:, None] * share + grain
    edge = smooth(0, 9, np.minimum(np.arange(b - a), np.arange(b - a)[::-1]).astype(np.float32))[None, :, None]
    # Right of the tower the roof of the house begins at 432.
    plate[rows, a:b] = np.where(rows[:, None, None] < 420, filled * edge + original[rows, a:b] * (1 - edge), filled)
    plate[425:, 3127 - left :] = original[425:, 3127 - left :]
    return plate


def tower(level: int) -> tuple[np.ndarray, np.ndarray]:
    """The picture and, separately, where the tower itself is (it stays solid where the map fades out)."""
    left = TOWER[0]
    original = np.asarray(MAP.crop(TOWER), dtype=np.float32)
    height, width = original.shape[:2]
    plate = sea(original)
    painted = plate.copy()
    painted[JOIN:] = original[JOIN:]
    top = TOPS[level]
    # Which painted rows of the wall build this height, from the gallery down; every storey keeps its window.
    shade, plain, window = np.arange(312, 326), np.arange(373, 401), np.arange(398, 453)
    wanted = JOIN - top
    if wanted <= 40:
        source = np.interp(np.arange(wanted), [0, 13, 14, wanted - 1], [312, 325, 451, 469])
    elif wanted <= 158:
        source = np.concatenate([shade[:12], np.arange(JOIN - wanted + 12, JOIN)]).astype(np.float32)
    else:
        extra = wanted - 158
        storey = np.empty(0)
        while extra >= 80:
            storey = np.concatenate([storey, window])
            extra -= len(window)
        storey = np.concatenate([storey, np.linspace(plain[0], plain[-1], extra)])
        source = np.concatenate([shade, storey, np.arange(326, JOIN)]).astype(np.float32)
    solid = np.zeros((height, width), dtype=np.float32)
    columns = np.arange(width, dtype=np.float32) + left
    previous = None
    for index, row in enumerate(source):
        y = top + index
        new_left, new_right = wall(y)
        old_left, old_right = wall(row)
        at = (columns - new_left) / (new_right - new_left)
        x = np.clip(old_left + at * (old_right - old_left) - left, 0, width - 1)
        low, share = int(row), row - int(row)
        line = np.stack([np.interp(x, np.arange(width), original[low, :, channel] * (1 - share) + original[min(low + 1, height - 1), :, channel] * share) for channel in range(3)], axis=1)
        # Where two storeys meet, the paint runs over.
        if index and abs(row - source[index - 1]) > 2:
            previous = [painted[y - 1].copy(), 0]
        if previous is not None and previous[1] < 9:
            mix = 1 - (previous[1] + 1) / 10
            line = line * (1 - mix) + previous[0] * mix
            previous[1] += 1
        if y < 424 <= row:
            # Down there the roof of the house touches the wall: take the outline from further up.
            clean = original[373 + index % 28]
            outline = np.clip((at - 0.95) / 0.03, 0, 1)[:, None]
            edge_left, edge_right = wall(373 + index % 28)
            xs = np.clip(edge_left + at * (edge_right - edge_left) - left, 0, width - 1)
            line = line * (1 - outline) + np.stack([np.interp(xs, np.arange(width), clean[:, channel]) for channel in range(3)], axis=1) * outline
        inside = np.clip(np.minimum(columns - (new_left - 2.2), (new_right + 2.2) - columns), 0, 1)
        painted[y] = painted[y] * (1 - inside[:, None]) + line * inside[:, None]
        solid[y] = inside
    # The gallery with its lantern sits on the wall, as wide as the wall is there.
    old_left, old_right = wall(WALL_TOP)
    new_left, new_right = wall(top)
    size = float((new_right - new_left) / (old_right - old_left))
    box = (2996, 100, 3148, 318)
    scale = 4
    mask = Image.new("L", ((box[2] - box[0]) * scale, (box[3] - box[1]) * scale), 0)
    ImageDraw.Draw(mask).polygon([((2760 + x / 2 - box[0]) * scale, (40 + y / 2 - box[1]) * scale) for x, y in HEAD], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(2.4))
    head = Image.merge("RGBA", (*MAP.crop(box).resize(mask.size, Image.LANCZOS).split(), mask))
    wide, high = round((box[2] - box[0]) * size), round((box[3] - box[1]) * size)
    head = np.asarray(head.resize((wide, high), Image.LANCZOS), dtype=np.float32)
    middle_old, middle_new = (old_left + old_right) / 2, (new_left + new_right) / 2
    px, py = round(float(middle_new - (middle_old - box[0]) * size)) - left, round(top - (WALL_TOP - box[1]) * size)
    alpha = head[..., 3:] / 255
    painted[py : py + high, px : px + wide] = painted[py : py + high, px : px + wide] * (1 - alpha) + head[..., :3] * alpha
    solid[py : py + high, px : px + wide] = np.maximum(solid[py : py + high, px : px + wide], alpha[..., 0])
    return painted, solid


if __name__ == "__main__":
    only = sys.argv[1] if len(sys.argv) > 1 else ""
    (OUT / "map").mkdir(parents=True, exist_ok=True)
    for place, box, view, paint in (("orchard", ORCHARD, (1010, 462, 1650, 902), orchard), ("lighthouse", TOWER, (2620, 0, 3493, 600), tower)):
        if only not in ("", place):
            continue
        base = np.asarray(MAP.crop(box), dtype=np.float32)
        for level in range(5):
            result = paint(level)
            painted, solid = result if isinstance(result, tuple) else (result, None)
            if solid is not None:
                # The map fades out over its first 5.5 %: water painted over it fades with it, the tower does not.
                fade = np.clip((np.arange(base.shape[0], dtype=np.float32) + box[1]) / (0.055 * MAP.height), 0, 1)[:, None]
                layer(base, painted, np.maximum(fade, solid)).save(OUT / f"map/{place}-{level}.webp", quality=88, method=6)
            elif level:
                layer(base, painted).save(OUT / f"map/{place}-{level}.webp", quality=88, method=6)
            whole = MAP.copy()
            whole.paste(Image.fromarray(np.clip(painted, 0, 255).astype(np.uint8)), box[:2])
            whole.crop(view).resize((640, 440), Image.LANCZOS).save(OUT / f"{place}-{level}.webp", quality=84, method=6)
