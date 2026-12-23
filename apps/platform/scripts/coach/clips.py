"""Whole-body loops of our digital human coach for the two-minute check: standing, arms up, squat, one-leg stand.

Every frame is the digital human's own footage with its finished cut-out, brought to one size and one floor line. The
movements are retimed to an even, unhurried pace; the way back of the arm raise is the way up played backwards.

  python scripts/coach/clips.py FOOTAGE CUTOUTS [clip ...]
    FOOTAGE  folder with 八段锦（单模型）.mp4 …          (F:/FormPilot/模型演示/模型演示)
    CUTOUTS  workspace with work/edl.json, norm, matte   (F:/FormPilot/workspaces/digital-human-20261201)

Writes public/assets/coach/clips/<clip>.webm (VP9 with alpha), <clip>.mp4 (colour over alpha, for browsers without alpha
video), <clip>.webp (its first picture) and clips.json (size, length, the part that repeats while a position is held).
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'public/assets/coach/clips'
W, H, FLOOR = 720, 800, 786       # picture; the sole of the shoes stands on FLOOR
BODY = 648 / 720                  # 720 = standing height on the shared stage of the cut-outs
FPS = 30
NAMES = {'baduanjin': '八段锦', 'taijiquan': '太极拳', 'wuqinxi': '五禽戏', 'yijinjing': '易筋经'}


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def go(a, b, seconds, soft=0.5):
    """Source frames from a to b; soft = how much the movement starts and ends slowly."""
    t = np.arange(round(seconds * FPS)) / round(seconds * FPS)
    return a + (b - a) * (soft * ease(t) + (1 - soft) * t)


def sway(a, b, seconds):
    """There and back again, for standing still like a person."""
    t = np.arange(round(seconds * FPS)) / round(seconds * FPS)
    return a + (b - a) * (0.5 - 0.5 * np.cos(2 * np.pi * t))


CLIPS = {
    # gap: where the legs are, in the camera picture (x0, y0, x1, y1), for the strip of wall between them; wedge: its top,
    # where the wall is as warm as the cloth, as an outline in the first and in the last source frame.
    'stand': dict(routine='baduanjin', gap=(676, 545, 712, 960), wedge=[[(692.4, 512), (690.4, 555), (689.4, 595), (688, 655), (687.6, 780), (697.4, 780), (697, 655), (695.4, 595), (694.4, 555)]],
                  frames=sway(20, 200, 8)),
    'reach': dict(routine='baduanjin', gap=(668, 640, 712, 1050), wedge=[
        [(688.4, 614), (685.6, 640), (684.6, 660), (683.6, 700), (682.6, 780), (682, 850), (693.5, 850), (693.5, 780), (692.5, 700), (691.5, 660), (690.5, 640)],
        [(690.4, 614), (687.6, 640), (686.6, 660), (684.6, 700), (683.2, 780), (681, 850), (698.5, 850), (697, 780), (694.7, 700), (692.8, 660), (692.4, 640)]],
                  frames=np.concatenate([
        go(14172, 14180, 0.3, 0), go(14180, 14250, 1.8), go(14250, 14266, 0.6, 0), go(14266, 14250, 0.2, 0), go(14250, 14180, 1.7), go(14180, 14172, 0.3, 0)])),
    'squat': dict(routine='yijinjing', cx=633, frames=np.concatenate([
        go(11262, 11280, 0.35, 0), go(11280, 11396, 1.2), go(11396, 11424, 0.35, 0), go(11424, 11546, 1.2), go(11546, 11562, 0.3, 0)]), seam=6),
    # The held part (from 'hold' to the end) repeats for as long as the person stands on one foot.
    'balance': dict(routine='wuqinxi', cx=430, frames=np.concatenate([go(19642, 19698, 1.7), sway(19698, 19718, 4)]), hold=1.7),
}


def whole(picture):
    return np.clip(np.round(picture), 0, 255).astype(np.uint8)


class Footage:
    def __init__(self, footage, cutouts, routine, first, last, gap=None, wedge=None):
        self.gap, self.wedge = gap, wedge
        edl = json.loads((cutouts / 'work/edl.json').read_text('utf-8'))[routine]
        self.seg = next(s for s in edl['segments'] if s['start'] <= first < s['end'])
        assert last < self.seg['end'], 'one clip must stay inside one camera segment'
        self.norm = json.loads((cutouts / f'work/norm/{routine}.json').read_text('utf-8'))['groups'][self.seg['framing']]
        x, y, w, h = self.seg['crop']
        n = last - first + 1
        read = lambda path, start, vf, fmt, ch: np.frombuffer(subprocess.run(
            ['ffmpeg', '-v', 'quiet', '-ss', f'{max(0, (start - 0.5) / FPS):.4f}', '-i', str(path), '-vf', vf, '-fps_mode', 'passthrough', '-frames:v', str(n),
             '-f', 'rawvideo', '-pix_fmt', fmt, '-'], stdout=subprocess.PIPE, check=True).stdout, np.uint8).reshape(-1, h, w, ch)
        self.first = first
        self.rgb = read(footage / f'{NAMES[routine]}（单模型）.mp4', first, f'crop={w}:{h}:{x}:{y}', 'rgb24', 3)
        self.alpha = read(cutouts / f'work/matte/{routine}/{self.seg["id"]}.alpha.mkv', first - self.seg['start'], 'null', 'gray', 1)[..., 0]
        assert len(self.rgb) == len(self.alpha) == n

    def picture(self, frame, cx):
        """One premultiplied RGBA picture on the clip's canvas. Positions between two frames are blended."""
        i = frame - self.first
        lo = int(np.floor(i))
        share = float(i - lo)
        out = self._place(lo, cx)
        return whole(out if share < 0.02 else out * (1 - share) + self._place(min(lo + 1, len(self.rgb) - 1), cx) * share)

    def _place(self, i, cx):
        alpha = self.alpha[i].astype(np.float32) / 255
        rgb = self.rgb[i].astype(np.float32)
        # In some cut-outs the solid part is 0.92, not 1.
        alpha = np.clip((alpha - 0.30) / 0.62, 0, 1)
        # The studio wall is grey, skin is pink: fingers the cut-out left half clear become solid, half clear wall goes.
        warm = cv2.GaussianBlur(rgb[..., 0] - rgb[..., 2], (0, 0), 0.8)
        wall = np.median(rgb[self.alpha[i] < 8], 0)
        skin = np.clip((warm - (wall[0] - wall[2])) / (44 - (wall[0] - wall[2])), 0, 1)
        if self.wedge:
            start, end = np.float32(self.wedge[0]), np.float32(self.wedge[-1])
            outline = start + (end - start) * i / max(1, len(self.rgb) - 1)
            shape = np.zeros((4 * alpha.shape[0], 4 * alpha.shape[1]), np.uint8)
            cv2.fillPoly(shape, [np.round((outline + 0.5) * 4).astype(np.int32)], 255)
            alpha *= 1 - cv2.resize(shape, alpha.shape[::-1], interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        if self.gap:            # between the legs the cut-out left a strip of wall solid
            x0, y0, x1, y1 = self.gap
            strip = ((warm < wall[0] - wall[2] + 12) & (rgb[..., 1] > 118))[y0:y1, x0:x1].astype(np.uint8)
            strip = cv2.morphologyEx(strip, cv2.MORPH_CLOSE, np.ones((15, 3), np.uint8))
            count, label, stats, _ = cv2.connectedComponentsWithStats(strip)
            if count > 1:
                strip = (label == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
                alpha[y0:y1, x0:x1] *= 1 - cv2.GaussianBlur(cv2.dilate(strip, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 0.8)
        core = (alpha > 0.96).astype(np.float32)
        weight = cv2.GaussianBlur(core, (0, 0), 2.2)
        beside = np.clip(weight / 0.08, 0, 1)
        soft = np.maximum(alpha * np.maximum(beside, np.clip((skin - 0.4) / 0.3, 0, 1)), np.where(alpha > 0.1, np.clip((skin - 0.45) / 0.4, 0, 1), 0))
        # Soft edges take the colour of the solid part next to them, further out their own colour without the wall in it.
        near = cv2.GaussianBlur(rgb * core[..., None], (0, 0), 2.2) / np.maximum(weight, 1e-3)[..., None]
        own = (rgb - wall * (1 - soft[..., None])) / np.maximum(soft, 0.3)[..., None]
        rgb = np.where((alpha > 0.96)[..., None], rgb, np.clip(near * beside[..., None] + own * (1 - beside[..., None]), 0, 255))
        alpha = np.where(alpha > 0.96, alpha, soft)
        k = self.norm['scale'] * BODY
        matrix = np.float32([[k, 0, W / 2 - k * cx], [0, k, FLOOR - k * self.norm['floor']]])
        premultiplied = np.dstack([rgb * alpha[..., None], alpha * 255])
        return cv2.warpAffine(premultiplied, matrix, (W, H), flags=cv2.INTER_AREA if k < 0.6 else cv2.INTER_LINEAR)


def encode(name, pictures):
    OUT.mkdir(parents=True, exist_ok=True)

    def straight(p):
        a = p[..., 3:].astype(np.float32)
        return np.dstack([whole(np.where(a > 0, p[..., :3].astype(np.float32) * 255 / np.maximum(a, 1), 0)), p[..., 3]])

    def pipe(size, pix, convert, options, file):
        out = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', pix, '-s', size, '-r', str(FPS), '-i', '-', '-an', *options, str(OUT / file)], stdin=subprocess.PIPE)
        for p in pictures:
            out.stdin.write(convert(p).tobytes())
        out.stdin.close()
        assert out.wait() == 0

    pipe(f'{W}x{H}', 'rgba', straight, ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '33', '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', '-g', '30',
                                        '-auto-alt-ref', '0'], f'{name}.webm')
    pipe(f'{W}x{2 * H}', 'rgb24', lambda p: np.vstack([p[..., :3], np.repeat(p[..., 3:], 3, 2)]), ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
                                                                                                    '-crf', '23', '-g', '30', '-movflags', '+faststart'], f'{name}.mp4')
    Image.fromarray(straight(pictures[0]), 'RGBA').save(OUT / f'{name}.webp', quality=88, method=6)


def main():
    footage, cutouts = Path(sys.argv[1]), Path(sys.argv[2])
    for name in sys.argv[3:] or CLIPS:
        spec = CLIPS[name]
        frames = spec['frames']
        source = Footage(footage, cutouts, spec['routine'], int(np.floor(frames.min())), int(np.ceil(frames.max())) + 1, spec.get('gap'), spec.get('wedge'))
        with ThreadPoolExecutor(4) as pool:
            pictures = list(pool.map(lambda f: source.picture(f, spec.get('cx', source.norm['cx'])), frames))
        del source
        seam = spec.get('seam', 0)
        for i in range(seam):       # the last pictures melt into the first ones
            share = (i + 1) / (seam + 1)
            k = len(pictures) - seam + i
            pictures[k] = whole(pictures[k] * (1 - share) + pictures[0] * share)
        encode(name, pictures)
        print(name, len(pictures), 'pictures', *(f'{p.suffix} {p.stat().st_size // 1024} KB' for p in sorted(OUT.glob(f'{name}.*'))))
    index = {name: {'width': W, 'height': H, 'seconds': round(len(spec['frames']) / FPS, 3), **({'hold': spec['hold']} if 'hold' in spec else {})} for name, spec in sorted(CLIPS.items())}
    (OUT / 'clips.json').write_text(json.dumps(index, indent=1) + '\n', 'utf-8', newline='\n')


main()
