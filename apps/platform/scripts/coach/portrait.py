"""Builds the coach's portrait for the lesson from the key pictures of our digital human.

The key pictures (looking ahead, turned, bowed, tilted, shoulders up; same framing, clear background) are cut into layers that move on
their own: the hair behind the face, the neck, the shirt, and the face with the fringe. Between two neighbouring pictures a grid says
where every place goes, so the page can show any moment in between.

    python scripts/coach/portrait.py <folder with the key pictures>

Writes public/assets/coach/portrait/: one picture per pose (head above, neck below), three shirts, the closed eyes, the grids and
portrait.json. The hand-read places are in portrait_points.py.
"""
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator, splev, splprep
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

from portrait_points import COLLAR, FACE_SIDES, IRIS, JAW, NAMES, POINTS, SHIRT, SIDES

OUT = Path('public/assets/coach/portrait')
SIZE = 1254
HEAD = (285, 130, 985, 790)      # the part of the picture that holds the head in every pose
NECK = (512, 560, 778, 832)
FACE = (420, 400, 868, 816)      # where it matters what belongs to the face and what to the hair behind it (stored at half size)
BODY = (110, 594, 1170, 1374)    # goes on below the pictures: the shirt comes up with the shoulders
LIDS = (470, 410, 812, 612)
HEAD_STEP, BODY_STEP = 10, 20
NECK_STEP = 16
GAP = 12                         # clear rows between the head and what is stored below it
KEYS = ['front', 'left2', 'left', 'right2', 'right', 'down2', 'down', 'tiltl2', 'tiltl', 'tiltr2', 'tiltr', 'shrug2', 'shrug']
# For every movement: its key pictures in order, and how far along each one is (measured from the nose, the eyes or the buttons).
MOVES = {
    'left': (['front', 'left2', 'left'], [0, .77, 1]),
    'right': (['front', 'right2', 'right'], [0, .83, 1]),
    'down': (['front', 'down2', 'down'], [0, .57, 1]),
    'tiltLeft': (['front', 'tiltl2', 'tiltl'], [0, .59, 1]),
    'tiltRight': (['front', 'tiltr2', 'tiltr'], [0, .74, 1]),
    'shrug': (['front', 'shrug2', 'shrug'], [0, .33, 1]),
}
RAISED = {'shrug2': 33, 'shrug': 123}          # how far the collar has gone up in these two
HAIR_DARK = np.float32([26, 21, 24])
yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)


def smooth(lo, hi, v):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def polygon(points):
    """A soft-edged mask of a polygon, one pixel wide at the edge."""
    s = 4
    m = np.zeros((SIZE * s, SIZE * s), np.uint8)
    cv2.fillPoly(m, [np.round((np.float32(points) + .5) * s).astype(np.int32)], 255)
    return cv2.resize(m, (SIZE, SIZE), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def load(folder, key):
    return np.asarray(Image.open(folder / f'{key}.png').convert('RGBA')).astype(np.float32)


def grey(im):
    return (im[..., 0] * .299 + im[..., 1] * .587 + im[..., 2] * .114) * im[..., 3] / 255


def moved(im, dx, dy):
    if abs(dx) < .02 and abs(dy) < .02:
        return im
    a = im[..., 3:] / 255
    out = cv2.warpAffine(np.dstack([im[..., :3] * a, im[..., 3]]), np.float32([[1, 0, dx], [0, 1, dy]]), (SIZE, SIZE), flags=cv2.INTER_CUBIC)
    al = np.clip(out[..., 3:], 0, 255)
    return np.dstack([np.clip(out[..., :3] / np.maximum(al / 255, 1e-3), 0, 255), al])


def collar_shift(front, im):
    """How far the collar of a picture sits from the collar of the front picture."""
    x0, y0, x1, y1 = 500, 770, 800, 1010
    a, b = grey(front)[y0:y1, x0:x1], grey(im)[y0:y1, x0:x1]
    (dx, dy), r = cv2.phaseCorrelate(a, b, cv2.createHanningWindow((x1 - x0, y1 - y0), cv2.CV_32F))
    return dx, dy, r


def jaw_line(key, im, shift):
    """The jaw as a dense line: a curve through the points read by eye, moved onto the real edge next to it. Where the face meets the hair
    without an ear between them, the line goes on up to the fringe."""
    ox, oy, s, pts = JAW[key]
    p = np.float32(pts) / s + np.float32([ox, oy])
    if key.startswith('left'):
        p = np.vstack([np.float32(FACE_SIDES[key][0])[::-1], p])
    elif key.startswith('right'):
        p = np.vstack([p, np.float32(FACE_SIDES[key][1])])
    p = p - np.float32(shift)
    tck, _ = splprep(p.T, s=len(p) * .6, k=3)
    u = np.linspace(0, 1, 560)
    c = np.stack(splev(u, tck), 1)
    d = np.stack(splev(u, tck, der=1), 1)
    n = np.stack([-d[:, 1], d[:, 0]], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    n *= np.where(n[np.argmax(c[:, 1]), 1] < 0, -1, 1)          # outwards, away from the face
    g = gaussian_filter(grey(im), .7)
    off = np.arange(-4, 4.01, .25)
    q = c[:, None] + n[:, None] * off[None, :, None]
    v = cv2.remap(g, q[..., 0].astype(np.float32), q[..., 1].astype(np.float32), cv2.INTER_LINEAR)
    drop = v[:, :-4] - v[:, 4:]                                  # brightness lost across one pixel
    mid = (off[:-4] + off[4:]) / 2
    drop = gaussian_filter1d(drop, 5, axis=0) * np.exp(-(mid / 3.2) ** 2)
    o = gaussian_filter1d(mid[drop.argmax(1)], 7)
    return c + n * (o[:, None] + .35)


def bled(rgb, sure, sigma=1.6):
    """Colours carried outwards from the pixels that surely belong to a layer, for its soft edge."""
    out, have = rgb.copy(), sure.astype(np.float32)
    for s in (sigma, sigma * 3, sigma * 8):
        w = gaussian_filter(have, s)
        c = np.dstack([gaussian_filter(rgb[..., i] * have, s) for i in range(3)]) / np.maximum(w, 1e-4)[..., None]
        need = (~sure) & (w > 1e-3)
        out[need] = c[need]
        sure = sure | need
        rgb, have = out, sure.astype(np.float32)
    return out


def biggest(mask, least=900):
    """Only the large connected parts: no specks."""
    n, part, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    good = np.where(stats[:, cv2.CC_STAT_AREA] >= least)[0]
    return np.isin(part, good[good > 0])


def cut(key, im, shift, before=None, tilt=None):
    """One key picture → the head, the neck, and what belongs to the face (all full size, straight colours)."""
    rgb, a = im[..., :3], im[..., 3] / 255
    jaw = jaw_line(key, im, shift)
    # Heights are counted along the upright face, also where the head is tilted.
    turn = np.float32([[1, 0, 0], [0, 1, 0]]) if tilt is None else np.float32(tilt)
    back = cv2.invertAffineTransform(turn)
    upright = back[1, 0] * xx + back[1, 1] * yy + back[1, 2]
    across = back[0, 0] * xx + back[0, 1] * yy + back[0, 2]

    def at(points):
        return np.float32(points) @ turn[:, :2].T + turn[:, 2]

    def level(points):
        return np.float32(points) @ back[:, :2].T + back[:, 2]
    left, right = ([(x - shift[0], y - shift[1]) for x, y in side] if key in FACE_SIDES else side for side in FACE_SIDES.get(key, FACE_SIDES['front']))
    flat_jaw = level(jaw)
    if tilt is not None:                                         # from the ends of the jaw up to the ear lobes
        flat_jaw = np.vstack([*([left[0]] if flat_jaw[0, 1] > left[0][1] else []), flat_jaw, *([right[0]] if flat_jaw[-1, 1] > right[0][1] else [])])
    face = polygon(np.vstack([at(flat_jaw), at([[flat_jaw[-1, 0], 400], [flat_jaw[0, 0], 400]])]))
    bare = 'L' if key.startswith('left') else 'R' if key.startswith('right') else '-'
    light = rgb @ np.float32([.299, .587, .114])
    warm = rgb[..., 0] - rgb[..., 2]
    skin_or_cloth = gaussian_filter(np.maximum(smooth(16, 34, warm), smooth(112, 165, light)), .5)
    strip = (xx > 536) & (xx < 748)
    if key == 'shrug':
        collar = [(526.5, 623.8), (540, 635.4), (563, 646), (593.8, 659), (620.8, 667), (630, 674), (635.4, 697), (645.8, 697), (648.5, 674), (659, 666), (686, 657.7), (713, 647), (736, 633.5), (749.6, 620), (740, 596), (536, 596)]
        low = yy > 598
        sure = (yy > 690) | ((yy > 672) & (xx > 560) & (xx < 735))
    else:
        collar = COLLAR.get(key, COLLAR['front'])
        low = ((yy > 574) & strip) | (yy > 690)
        up = 33 if key == 'shrug2' else 0
        sure = (yy > 776) | ((yy > 728 - up) & (xx > 540) & (xx < 750)) | ((yy > 700 - up) & (xx > 578) & (xx < 706))
    opening = polygon(collar)
    body = np.where(sure, 1, np.maximum(skin_or_cloth, opening if key != 'shrug' else 0)) * low * (1 - face)
    if key != 'shrug':                                           # the light rim of the jaw in front of the hair is not neck
        solid = biggest(cv2.morphologyEx((body > .5).astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)))
        body *= cv2.dilate(solid.astype(np.uint8), np.ones((7, 7), np.uint8))
    head_a = a * (1 - body)
    head_a *= cv2.dilate(biggest(head_a > .3).astype(np.uint8), np.ones((7, 7), np.uint8))
    head = np.dstack([rgb, head_a * 255])
    edge = (body > .02) & (body < .98) & low
    head[..., :3][edge] = bled(rgb, (body < .04) & (a > .6))[edge]
    near = (face > 0) & (face < 1) & low                         # the colours of the face reach a little past the jaw
    head[..., :3][near] = bled(rgb, (face >= 1) & (a > .6), 1.0)[near]

    room = cv2.dilate((opening > 0).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    seen = body * a * (room | (strip & (yy < 742) & (key != 'shrug')))
    solid = biggest(cv2.morphologyEx((seen > .5).astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)) if key != 'shrug' else np.ones((3, 3), np.uint8)), 200)
    seen *= cv2.dilate(solid.astype(np.uint8), np.ones((3, 3), np.uint8))
    if key == 'shrug2':                                          # the dark inside of the collar fades out where the hair hung in front of it
        seen *= np.where(light < 150, smooth(682, 702, yy), 1)
    neck_rgb = bled(rgb, (seen > .97), 1.2)
    neck_a = seen.copy()
    # Behind the face the neck goes on: each column carries its first colour under the jaw upwards.
    first = {}
    for x in range(537, 748):
        col, jy = np.where(seen[:, x] > .95)[0], np.where(face[:, x] > .5)[0]
        if len(col) and len(jy) and 0 <= col[0] - jy[-1] < 14:
            first[x] = col[0]
    if len(first) > 40:
        lo, hi = min(first), max(first)
        xs = np.arange(lo, hi + 1)
        known = np.array(sorted(first))
        tops = np.interp(xs, known, [first[x] for x in known])
        cols = np.stack([np.interp(xs, known, [neck_rgb[first[x] + 2, x, i] for x in known]) for i in range(3)], 1)
        cols = gaussian_filter1d(cols, 4, axis=0)
        for x, y, c in zip(xs, tops, cols):
            r = np.arange(int(y) - 78, int(y) + 2)
            neck_rgb[r, x] = c * (1 - .10 * np.clip((y - r) / 60, 0, 1))[:, None]
            neck_a[r, x] = 1
    if before is not None:                                       # chin on the collar: the hidden neck comes from the pose before
        d_rgb, d_a = before
        w = np.clip(seen, 0, 1)[..., None]
        hidden = face > 0
        neck_rgb = np.where(hidden[..., None], d_rgb, neck_rgb * w + d_rgb * (1 - w))
        neck_a = np.where(hidden, d_a, np.maximum(seen, d_a) if key == 'shrug' else seen)
    # The face with what hangs in front of it, down to the jaw; further up the whole head moves as one. The line of the jaw is sharp,
    # the border through the strands in front of the ears is soft.
    top = min(left[-1][1], right[-1][1])
    ends = min(p[0][1] for p, side in ((left, 'L'), (right, 'R')) if side != bare)
    sides = [flat_jaw[len(flat_jaw) // 2], *(right if bare != 'R' else [flat_jaw[-1], (flat_jaw[-1, 0], top)]), *(left if bare != 'L' else [flat_jaw[0], (flat_jaw[0, 0], top)])[::-1]]
    flat = polygon(at(np.float32(sides)))
    wide = np.clip(gaussian_filter(cv2.dilate(flat, np.ones((9, 9), np.uint8)), 2) * 1.3, 0, 1) * (1 - smooth(ends + 2, ends + 12, upright))
    if bare != '-':
        wide *= across > 600 if bare == 'L' else across < 680
    mine = np.maximum(np.maximum(face * (upright > top - 20), wide), 1 - smooth(top - 26, top + 34, upright))
    # Behind it the hair layer is dark, a little further than the jaw but not as far as the soft borders.
    grown = cv2.dilate(face, np.ones((5, 5), np.uint8))
    whole = np.maximum(cv2.erode(np.maximum(face, flat) * (upright > top + 34), np.ones((9, 9), np.uint8)), grown * smooth(ends + 4, ends + 14, upright))
    if bare != '-':
        whole = np.maximum(whole, grown * smooth(top + 30, top + 40, upright) * ((across < 600) if bare == 'L' else (across > 680)))
    if key[0] in 'lr':                                           # strands over the neck at the corner of the jaw
        over = (yy < 652) & (yy > 574) & ((xx > 655) if key.startswith('left') else (xx < 630)) & (body < .5)
        rows = [np.where(body[y] > .5)[0] for y in range(574, 652)]
        for y, r in zip(range(574, 652), rows):
            r = r[(r > 530) & (r < 752)]
            over[y] &= (xx[0] < (r.max() - 2 if len(r) else 0)) & (xx[0] > (r.min() + 2 if len(r) else SIZE))
        mine = np.maximum(mine, gaussian_filter(over.astype(np.float32), .8))
    return head, (neck_rgb, np.clip(neck_a, 0, 1)), face, body, (mine, whole), jaw


def with_dark_hair(neck):
    """Dark hair right behind the neck, so that no gap opens beside it while the head moves."""
    rgb, a = neck
    xs = np.where(a[640] > .5)[0]
    lo, hi = (xs.min(), xs.max()) if len(xs) else (568, 714)
    blob = smooth(lo - 26, lo - 12, xx) * (1 - smooth(hi + 12, hi + 26, xx)) * smooth(570, 584, yy) * (1 - smooth(658, 674, yy))
    al = a + blob * (1 - a)
    return np.dstack([(rgb * a[..., None] + HAIR_DARK * (blob * (1 - a))[..., None]) / np.maximum(al, 1e-3)[..., None], al * 255])


def neck_sides(neck, down):
    """Left and right outline of the neck, row by row, from above the jaw to the collar."""
    a = neck[1]
    out = []
    for y in range(NECK[1], NECK[3] + 1, NECK_STEP):
        r = np.where((a[min(SIZE - 1, y - down)] > .5) & (xx[0] > 530) & (xx[0] < 756))[0]
        out.append((r.min(), r.max() + 1) if len(r) > 90 else (np.nan, np.nan))
    out = np.float32(out)
    rows = np.arange(len(out))
    for i in (0, 1):
        ok = np.isfinite(out[:, i])
        out[:, i] = gaussian_filter1d(np.interp(rows, rows[ok], out[ok, i]), 1)
    return out


def shirt(key, im, face, body, near=None):
    """The shirt without neck and hair. `near` is the shirt of the half lifted picture: with the shoulders right up the ends of the hair lie on
    the cloth, and what they hide there is taken from it."""
    rgb, a = im[..., :3].copy(), im[..., 3] / 255
    if near is None:
        opening = polygon(COLLAR['shrug2' if key == 'shrug2' else 'front'])
        top = 696 if key == 'shrug2' else 722
        return np.dstack([bled(rgb, (body > .97) & (a > .97) & (yy > top) & (opening < .02), 1.2) * (a < .999)[..., None] + rgb * (a >= .999)[..., None], a * (1 - opening) * (yy > top) * body * 255])
    x0, x1 = 392, 898                                            # between these the hair may cover the line of the shoulders
    line = np.array([(a[590:760, x] * body[590:760, x] > .5).argmax() + 590 for x in range(SIZE)], np.float32)
    left = PchipInterpolator([350, 370, x0, 430, 470, 500, 522], [*line[[350, 370, x0]], 607, 618, 631.5, 641])
    right = PchipInterpolator([756, 780, 810, 850, x1, 920, 940], [640, 630, 617.5, 609.5, *line[[x1, 920, 940]]])
    xl, xr = np.arange(x0, 523), np.arange(756, x1 + 1)
    collar = [(527, 622), (534, 632), (545, 639), (563, 647), (593.8, 660), (620.8, 668), (630, 675), (635.4, 698), (645.8, 698), (648.5, 675), (659, 667), (686, 658.7), (713, 648), (730, 638), (742, 630), (751, 621)]
    area = polygon([(x0 - 4, left(x0)), *zip(xl, left(xl)), *collar, *zip(xr, right(xr)), (x1 + 5, right(x1)), (x1 + 5, 1254), (x0 - 4, 1254)])
    covered = (xx >= x0) & (xx <= x1) & (yy < 690)
    hidden = covered & (area > 0) & (body < .985)
    soft = np.clip(gaussian_filter(cv2.dilate(hidden.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(np.float32), 2.5) * 1.25, 0, 1) * covered
    here, there = (np.float32(SHIRT[k]) / 1.45 + np.float32([110, 560]) for k in ('shrug', 'shrug2'))
    coarse = np.stack(np.meshgrid(np.arange(0, SIZE + 8, 8), np.arange(0, SIZE + 8, 8)), -1).astype(np.float32)
    d = cv2.remap(spline_warp(here, there, coarse.reshape(-1, 2)).reshape(coarse.shape).astype(np.float32), xx / 8, yy / 8, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    cloth = cv2.remap(bled(near[..., :3], near[..., 3] > 250, 1.2), xx + d[..., 0], yy + d[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    sure = (covered & (soft < .01) & (area > .99)).astype(np.float32)
    gain = gaussian_filter((rgb @ np.float32([.299, .587, .114])) * sure, 14) / np.maximum(gaussian_filter((cloth @ np.float32([.299, .587, .114])) * sure, 14), 1e-3)
    gain = np.where(gaussian_filter(sure, 14) > 1e-3, np.clip(gain, .8, 1.15), 1)
    rgb = rgb * (1 - soft[..., None]) + np.clip(cloth * gain[..., None], 0, 255) * soft[..., None]
    return np.dstack([rgb, np.where(covered, area, a * body) * 255])


def longer(layer, below, d):
    """Carries a shirt on below the edge of its picture, with the cloth that has come up in the next picture (d: the grid to it)."""
    h = BODY[3]
    y2, x2 = np.mgrid[0:h, 0:SIZE].astype(np.float32)
    at = (x2 - BODY[0]) / BODY_STEP, (y2 - BODY[1]) / BODY_STEP
    px, py = (p + cv2.remap(d[..., i].astype(np.float32), *at, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE) for i, p in enumerate((x2, y2)))

    def solid(im):
        out = np.zeros((h, SIZE, 4), np.float32)
        out[:len(im)] = np.dstack([im[..., :3] * im[..., 3:] / 255, im[..., 3]])
        return out
    own, more = solid(layer), cv2.remap(solid(below), px, py, cv2.INTER_LINEAR)
    seam = slice(1196, 1240)
    gain = gaussian_filter1d(own[seam].sum(0), 24, axis=0) / np.maximum(gaussian_filter1d(more[seam].sum(0), 24, axis=0), 1)
    more[..., :3] *= np.clip(gain[None, :, :3], .85, 1.15)
    w = smooth(1222, 1248, y2)[..., None]
    out = own * (1 - w) + more * w
    return np.dstack([np.clip(out[..., :3] / np.maximum(out[..., 3:] / 255, 1e-3), 0, 255), np.clip(out[..., 3], 0, 255)])


def outline(layer, rows):
    """The outer edge of the hair on both sides at some heights; single flying hairs do not count."""
    a = gaussian_filter(layer[..., 3] / 255, 2.5) > .5
    out = []
    for y in rows:
        x = np.where(a[int(round(y))])[0]
        out += [(x.min(), y), (x.max(), y)]
    return out


def half_jaws(jaw):
    """Places along the jaw at the same shares of the way from the chin to each ear."""
    jaw = jaw[jaw[:, 1] > jaw[:, 1].max() - 108]                 # as far up as the ear lobes
    c = int(jaw[:, 1].argmax())
    out = []
    for part in (jaw[c::-1], jaw[c:]):
        way = np.r_[0, np.cumsum(np.linalg.norm(np.diff(part, axis=0), axis=1))]
        out += [tuple(part[np.searchsorted(way, way[-1] * f)]) for f in (.18, .36, .54, .72, .88)]
    return out


def places(key, other, layer, jaw, shift, behind):
    """All places known in both pictures, in the same order for both: those of the face, or those of the hair behind it."""
    turned = next((s for s in ('left', 'right') if s in key or s in other), None)
    away = {'left': 'L', 'right': 'R', None: '-'}[turned]        # the side that goes out of sight
    both = ['crown', 'topL', 'topR', 'gap', 'gapL', 'gapR', 'fringeA', 'fringeB', 'fringeC']
    if behind:
        names = both + [n for n in ('wideL', 'wideR', 'tipL1', 'tipR1', 'tipL2', 'tipR2', 'tipL3', 'tipR3', 'neckhairL', 'neckhairR') if n != f'wide{away}']
        names += [f'ear{s}{p}' for s in 'LR' for p in 'tob' if s != away]
    else:
        names = both + ['browL', 'browR', 'eyeLo', 'eyeLi', 'eyeLt', 'eyeLb', 'eyeRi', 'eyeRo', 'eyeRt', 'eyeRb', 'irisL', 'irisR', 'nose', 'mouthL', 'mouthC', 'mouthR', 'lip', 'chin']
    read = dict(zip(NAMES, POINTS[key]))
    p = [tuple(np.float32(read[n]) / 1.9 + np.float32([260, 120]) - np.float32(shift)) for n in names]
    if not behind:
        p += half_jaws(jaw)
        if key in IRIS and other in IRIS:
            p += [tuple(q) for q in np.float32(IRIS[key]) / 1.9 + np.float32([260, 120]) - np.float32(shift)]
        for s, side in zip('LR', FACE_SIDES[key]):
            if s != away:
                p += [(x - shift[0], y - shift[1]) for x, y in side]
    if turned:
        rows = SIDES[turned]
        mine = [i for i in range(len(rows[key])) if (i in ((2, 6, 10, 12) if turned == 'left' else (1, 5, 9))) != behind]
        p += [(rows[key][i][0] - shift[0], rows[key][i][1] - shift[1]) for i in mine]
        p += outline(layer, range(200, 430, 30))
        if behind:
            p += outline(layer, (460, 500, 540))[1 if turned == 'left' else 0::2]
    else:                                                        # bowing: the same shares of the way from the top to the widest place
        start = (read['topL'][1] + read['topR'][1]) / 3.8 + 120
        for i, side in enumerate('LR'):
            wide = read[f'wide{side}'][1] / 1.9 + 120
            p += outline(layer, [start + (wide - start) * f for f in ((.12, .24, .36, .48, .6, .72, .86) if behind else (.12, .24, .36, .48))])[i::2]
    return np.float32(p)


def spline_warp(src, dst, at, stiff=3e-4):
    """Thin-plate spline: carries the places src to dst and everything else smoothly with them."""
    n = len(src)

    def kernel(r2):
        return np.where(r2 > 0, r2 * np.log(np.maximum(r2, 1e-9)), 0) / 2
    k = kernel(((src[:, None] - src[None]) ** 2).sum(-1) / 1e4) + stiff * np.eye(n)
    p = np.hstack([np.ones((n, 1)), src / 100])
    m = np.zeros((n + 3, n + 3))
    m[:n, :n], m[:n, n:], m[n:, :n] = k, p, p.T
    w = np.linalg.solve(m, np.vstack([dst - src, np.zeros((3, 2))]))
    return kernel(((at[:, None] - src[None]) ** 2).sum(-1) / 1e4) @ w[:n] + np.hstack([np.ones((len(at), 1)), at / 100]) @ w[n:]


def on_grey(layer):
    a = layer[..., 3:] / 255
    return (layer[..., :3] * a + 128 * (1 - a)).astype(np.float32)


def flow_rest(a, b, first, most, blur):
    """What is still left to move after the first guess, seen by comparing the two pictures themselves."""
    q = np.dstack([xx, yy]) + first
    back = cv2.remap(on_grey(b), q[..., 0].astype(np.float32), q[..., 1].astype(np.float32), cv2.INTER_LINEAR, borderValue=(128, 128, 128))
    f = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    f.setFinestScale(1)
    f.setVariationalRefinementAlpha(40)
    ga, gb = (cv2.cvtColor(np.clip(i, 0, 255).astype(np.uint8), cv2.COLOR_RGB2GRAY) for i in (on_grey(a), back))
    v = f.calc(ga, gb, None)
    v = cv2.medianBlur(v[..., 0], 5), cv2.medianBlur(v[..., 1], 5)
    w = gaussian_filter(a[..., 3] / 255, 2) + .02
    v = np.dstack([gaussian_filter(c * w, blur) / gaussian_filter(w, blur) for c in v])
    size = np.linalg.norm(v, axis=-1, keepdims=True)
    return v * np.minimum(1, most / np.maximum(size, 1e-3))


def similarity(a, b):
    """Turn, size and place of the face between two pictures, from matching details."""
    s = cv2.SIFT_create(6000, contrastThreshold=.01)
    ga, gb = (cv2.cvtColor(np.clip(on_grey(i), 0, 255).astype(np.uint8), cv2.COLOR_RGB2GRAY) for i in (a, b))
    m = np.zeros(ga.shape, np.uint8)
    m[150:680, 380:910] = 255
    (ka, da), (kb, db) = s.detectAndCompute(ga, m), s.detectAndCompute(gb, None)
    good = [p for p, q in cv2.BFMatcher().knnMatch(da, db, k=2) if p.distance < .8 * q.distance]
    pa, pb = np.float32([ka[g.queryIdx].pt for g in good]), np.float32([kb[g.trainIdx].pt for g in good])
    mat, ok = cv2.estimateAffinePartial2D(pa, pb, ransacReprojThreshold=7)
    return mat, int(ok.sum())


def grid(box, step):
    x0, y0, x1, y1 = box
    g = np.stack(np.meshgrid(np.arange(x0, x1 + 1, step), np.arange(y0, y1 + 1, step)), -1).astype(np.float32)
    return g


def stretch(g, d, step):
    p = g + d
    return (np.diff(p[..., 0], axis=1).min() / step, np.diff(p[..., 1], axis=0).min() / step)


def save(layer, box, path, scale=1.0, quality=88):
    x0, y0, x1, y1 = box
    im = np.clip(layer[y0:y1, x0:x1], 0, 255)
    im[im[..., 3] < .5] = 0
    pil = Image.fromarray(np.round(im).astype(np.uint8), 'RGBA')
    if scale != 1:
        pil = pil.resize((round((x1 - x0) * scale), round((y1 - y0) * scale)), Image.LANCZOS)
    pil.save(path, 'WEBP', quality=quality, method=6, alpha_quality=92, exact=False)
    return path.stat().st_size


def layers(job):
    """Everything that is cut from one key picture."""
    folder, key = job
    front = load(folder, 'front')
    im = front if key == 'front' else load(folder, key)
    dx, dy, r = (0, 0, 1) if key in ('front', 'shrug2', 'shrug') else collar_shift(front, im)
    im = moved(im, -dx, -dy)
    before = near = None
    if key == 'down':                                            # what the chin hides there is taken from the pose before
        half = load(folder, 'down2')
        nx, ny, _ = collar_shift(front, half)
        _, before, *_ = cut('down2', moved(half, -nx, -ny), (nx, ny))
    if key == 'shrug':
        half = load(folder, 'shrug2')
        _, (n_rgb, n_a), half_face, half_body, *_ = cut('shrug2', half, (0, 0))
        up = RAISED['shrug'] - RAISED['shrug2']
        before = np.roll(n_rgb, -up, 0), np.roll(n_a, -up, 0) * (yy < SIZE - up)
        near = shirt('shrug2', half, half_face, half_body)
    tilt = similarity(front, im)[0] if key.startswith('tilt') else None
    head, neck, face, body, mine, jaw = cut(key, im, (dx, dy), before, tilt)
    top = shirt(key, im, face, body, near) if key in ('front', 'shrug2', 'shrug') else None
    return key, (dx, dy, r), head, with_dark_hair(neck), neck_sides(neck, RAISED.get(key, 0)), mine, jaw, top


def edge_places(la, lb, pa, pb):
    """More places on the outer edge of two shirts: each one goes to the nearest place on the other edge."""
    def rim(layer):
        mask = (layer[:1236, :, 3] > 127).astype(np.uint8)
        mask[1230:] = 0
        c = max(cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=len)[:, 0].astype(np.float32)
        return c[(c[:, 1] < 1226) & (c[:, 1] > 590) & ((c[:, 0] < 520) | (c[:, 0] > 770)) & (c[:, 0] > 113) & (c[:, 0] < 1167)]
    ca, cb = rim(la), rim(lb)
    for reach in (26, 14):
        some = ca[::34]
        to = some + spline_warp(pa, pb, some)
        apart = np.linalg.norm(to[:, None] - cb[None], axis=-1)
        ok = apart.min(1) < reach
        qa, qb = some[ok], cb[apart.argmin(1)][ok]
        far = np.linalg.norm(qa[:, None] - pa[None], axis=-1).min(1) > 9
        pa2, pb2 = np.vstack([pa, qa[far]]), np.vstack([pb, qb[far]])
        if reach == 26:                                          # a first, gentle step, so that the second one starts close
            pa2, pb2 = np.vstack([pa, qa[far]]), np.vstack([pb, (to[ok] * .3 + qb * .7)[far]])
            first = pa2, pb2
            some_to = some + spline_warp(*first, some)
            print(f'    edges apart {apart.min(1)[ok].mean():.1f} px at first, then {np.linalg.norm(some_to[:, None] - cb[None], axis=-1).min(1)[ok].mean():.1f}', flush=True)
    return pa2, pb2


def way(job):
    """The grid from one key picture to the next."""
    a, b, part, la, lb, sa, sb, ja, jb = job
    coarse = np.stack(np.meshgrid(np.arange(0, SIZE + 8, 8), np.arange(0, SIZE + 8, 8)), -1).astype(np.float32)

    def widen(d8):                                              # from every 8th pixel to every pixel
        return cv2.remap(d8.astype(np.float32), xx / 8, yy / 8, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    if part == 'body':
        pa, pb = edge_places(la, lb, *(np.float32(SHIRT[k]) / 1.45 + np.float32([110, 560]) for k in (a, b)))
        first = widen(spline_warp(pa, pb, coarse.reshape(-1, 2)).reshape(coarse.shape))
        rest, how, g, step = flow_rest(la, lb, first, 3, 12), 'shirt', grid(BODY, BODY_STEP), BODY_STEP
    else:
        g, step = grid(HEAD, HEAD_STEP), HEAD_STEP
        if a in POINTS and b in POINTS:
            pa, pb = places(a, b, la, ja, sa, part == 'back'), places(b, a, lb, jb, sb, part == 'back')
            first = widen(spline_warp(pa, pb, coarse.reshape(-1, 2)).reshape(coarse.shape))
            rest, how = flow_rest(la, lb, first, 5, 14), f'{len(pa)} places'
        else:
            mat, n = (np.float32([[1, 0, 0], [0, 1, 0]]), 0) if 'shrug' in b else similarity(la, lb)
            first = (np.dstack([xx, yy]).reshape(-1, 2) @ mat[:, :2].T + mat[:, 2]).reshape(SIZE, SIZE, 2).astype(np.float32) - np.dstack([xx, yy])
            rest, how = flow_rest(la, lb, first, 60, 9), f'{np.degrees(np.arctan2(mat[1, 0], mat[0, 0])):.1f} degrees, {n} matches'
    d = first + rest
    d = d[np.clip(g[..., 1], 0, 1236 if part == 'body' else SIZE - 1).astype(int), np.clip(g[..., 0], 0, SIZE - 1).astype(int)]
    tight = stretch(g, d, step)
    if part == 'head':                                           # how well the two jaws meet
        q = ja[60:-60]
        q = q + np.stack([map_coordinates(d[..., i], [(q[:, 1] - g[0, 0, 1]) / step, (q[:, 0] - g[0, 0, 0]) / step], order=1) for i in (0, 1)], 1)
        apart = np.sqrt(((q[:, None] - jb[None]) ** 2).sum(-1)).min(1)
        how += f'; jaws apart {apart.mean():.1f}, at most {apart.max():.1f} px'
    return f'{a}>{b}', part, d, f'{how}; moves up to {np.abs(d).max():.0f} px, tightest {tight[0]:.2f} {tight[1]:.2f}'


def main():
    folder = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    heads, necks, sides, aheads, shirts, shifts, jaws = {}, {}, {}, {}, {}, {}, {}
    with ProcessPoolExecutor(4) as pool:
        for key, (dx, dy, r), head, neck, side, ahead, jaw, top in pool.map(layers, [(folder, key) for key in KEYS]):
            heads[key], necks[key], sides[key], aheads[key], shifts[key], jaws[key] = head, neck, side, ahead, (dx, dy), jaw
            if top is not None:
                shirts[key] = top
            print(f'{key:7s} moved {-dx:6.2f} {-dy:6.2f} ({r:.2f})', flush=True)
        jobs = [(a, b, part, heads[a], heads[b], shifts[a], shifts[b], jaws[a], jaws[b]) for keys, _ in MOVES.values() for a, b in zip(keys, keys[1:])
                for part in ('head', 'back') if part == 'head' or b in POINTS]
        jobs += [(a, b, 'body', shirts[a], shirts[b], None, None, None, None) for a, b in (('front', 'shrug2'), ('shrug2', 'shrug'))]
        ways = list(pool.map(way, jobs))

    sizes = 0
    hx0, hy0, hx1, hy1 = HEAD
    nx0, ny0, nx1, ny1 = NECK
    fx0, fy0, fx1, fy1 = FACE
    fw, fh = (fx1 - fx0) // 2, (fy1 - fy0) // 2
    for key in KEYS:
        sheet = np.zeros((hy1 - hy0 + GAP + ny1 - ny0, hx1 - hx0, 4), np.float32)
        sheet[:hy1 - hy0] = heads[key][hy0:hy1, hx0:hx1]
        sheet[hy1 - hy0 + GAP:, :nx1 - nx0] = necks[key][ny0 - RAISED.get(key, 0):ny1 - RAISED.get(key, 0), nx0:nx1]
        mine, whole = (cv2.resize(m[fy0:fy1, fx0:fx1], (fw, fh), interpolation=cv2.INTER_AREA) for m in aheads[key])
        sheet[hy1 - hy0 + GAP:hy1 - hy0 + GAP + fh, hx1 - hx0 - fw:] = np.dstack([whole * 255, whole * 255, whole * 255, mine * 255])
        sizes += save(sheet, (0, 0, sheet.shape[1], sheet.shape[0]), OUT / f'{key}.webp')
    found = {(edge, part): d for edge, part, d, _ in ways}
    shirts['shrug2'] = longer(shirts['shrug2'], shirts['shrug'], found['shrug2>shrug', 'body'])
    shirts['front'] = longer(shirts['front'], shirts['shrug2'], found['front>shrug2', 'body'])
    for key, layer in shirts.items():
        if len(layer) < BODY[3]:
            layer = np.vstack([layer, np.zeros((BODY[3] - len(layer), SIZE, 4), np.float32)])
        sizes += save(layer, BODY, OUT / f'shirt-{key}.webp', quality=84)
    front, closed = load(folder, 'front'), load(folder, 'closed')
    dx, dy, _ = collar_shift(front, closed)
    closed = moved(closed, -dx, -dy)
    eye = [(494, 464), (506, 450), (530, 442), (562, 439), (592, 447), (611, 468), (612, 500), (592, 518), (556, 524), (512, 518), (490, 502)]
    eyes = np.maximum(polygon(eye), polygon([(1278 - x, y) for x, y in eye]))
    mouth = polygon([(578, 566), (640, 556), (704, 564), (712, 586), (690, 606), (640, 614), (592, 606), (572, 588)])
    patch = np.dstack([closed[..., :3], np.clip(gaussian_filter(np.maximum(eyes, mouth), 5) * 1.6 - .3, 0, 1) * 255])
    sizes += save(patch, LIDS, OUT / 'closed.webp', quality=92)

    blob, edges = [], {}
    for edge, part, d, note in ways:
        edges.setdefault(edge, {})[part] = sum(len(b) for b in blob)
        blob.append(np.round(d * 16).astype('<i2').tobytes())
        print(f'{edge} {part}: {note}', flush=True)
    (OUT / 'grids.bin').write_bytes(b''.join(blob))
    info = {
        'size': SIZE, 'head': HEAD, 'neck': NECK, 'face': FACE, 'body': BODY, 'lids': LIDS, 'headStep': HEAD_STEP, 'bodyStep': BODY_STEP, 'neckStep': NECK_STEP, 'gap': GAP, 'unit': 16,
        'keys': KEYS, 'moves': {n: {'keys': k, 'at': at} for n, (k, at) in MOVES.items()}, 'edges': edges,
        'necks': {k: {'raised': RAISED.get(k, 0), 'sides': np.round(sides[k], 1).tolist()} for k in KEYS},
    }
    (OUT / 'portrait.json').write_text(json.dumps(info, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    print('pictures', round(sizes / 1024), 'KB, grids', round(sum(len(b) for b in blob) / 1024), 'KB')


if __name__ == '__main__':
    main()
