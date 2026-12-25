"""The six warm-up movements of our digital human coach: films for the demonstration window, pictures for demo mode,
the key position of each movement, and the coach's bust, welcome picture and standing portrait.

  python scripts/coach/moves.py LOOPS KEYS [slug ...]        (numpy, opencv-python, Pillow and FFmpeg; not part of pnpm)
    LOOPS  folder with the finished transparent loops lateral.mkv … (FFV1 with straight alpha, 1200 x 1080, 30 fps, sole on
           line 1000)                                          (…/digital-human-redo-20261222/基础动作/01_透明母版)
    KEYS   folder with the key pictures front.png and b0.png   (…/digital-human-redo-20261222/基础动作/02_关键图)

Writes public/assets/coach/moves/<slug>.mp4 (film, several cycles so that the restart is rare), <slug>/00.webp … (demo mode:
00 is the rest position, then the way out; the way back shows the same pictures backwards, see src/features/coach/moves.ts),
<slug>.webp (key position, portrait) and moves.json; and coach-avatar.webp, coach-welcome.webp, coach-stand.webp next to it.
Afterwards measure the key positions again: python scripts/coach/anchors.py
"""
import json
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

COACH = Path(__file__).resolve().parents[2] / 'public/assets/coach'
OUT = COACH / 'moves'
FPS = 30
STAGE_W, STAGE_H, SOLE = 1200, 1080, 1000
WIDE = dict(w=1280, h=720, k=0.74, floor=684)            # films and demo mode; both hands stay in the picture overhead
TALL = dict(w=900, h=1200, k=1.2, floor=1140)            # key position

# loop: file in LOOPS; cycles: in the film; key: frame of the key position; ways: (rest frame, frames of the way out) in the loop.
# Demo mode is judged by the light pose model, which is not always right about our figure in wide trousers. It sees the left knee
# higher than the equally high right one, so the left way of the knee raise stops earlier; and it sees uneven knees for a moment of
# the squat, which `demo` (frames counted from the rest frame; otherwise every second one) leaves out.
MOVES = {
    'shoulder-rotation': dict(loop='circle', cycles=6, key=28, every=2),
    'overhead-raise': dict(loop='overhead', cycles=5, ways=[(14, 44)], key=62),
    'lateral-raise': dict(loop='lateral', cycles=5, ways=[(14, 38)], key=56),
    'step-jack': dict(loop='step', cycles=6, ways=[(4, 20), (54, 20)], key=25),
    'squat': dict(loop='squat', cycles=4, ways=[(20, 52)], demo=[*range(2, 30, 2), 33, 35, *range(36, 53, 2)], key=76),
    'knee-raise': dict(loop='knee', cycles=6, ways=[(5, 12), (49, 16)], key=22),
}


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def whole(picture):
    return np.clip(np.round(picture), 0, 255).astype(np.uint8)


class Studio:
    """A calm teal studio: light behind the figure, a lit floor, and a contact shadow that follows the feet."""

    def __init__(self, w, h, k, floor):
        self.w, self.h, self.k, self.floor = w, h, k, floor
        self.y, x = np.mgrid[:h, :w].astype(np.float32)
        reach = max(w * 0.62, 620 * k)
        colour = lambda bright, dark, t: np.float32(bright) * (1 - t) + np.float32(dark) * t        # BGR
        wall = colour([176, 163, 136], [106, 92, 66], smooth(np.hypot((x - w / 2) / reach, (self.y - h * 0.40) / (h * 0.86)))[..., None])
        ground = colour([186, 176, 152], [116, 103, 78], smooth(np.hypot((x - w / 2) / reach, (self.y - floor) / (144 * k / 0.74)))[..., None])
        edge = smooth((self.y - floor + 78 * k) / (35 * k))[..., None]
        grain = cv2.GaussianBlur(np.random.default_rng(5).normal(0, 1, (h, w)).astype(np.float32), (0, 0), 0.8)[..., None] * 1.1      # against banding
        self.empty = np.clip(wall * (1 - edge) + ground * edge + grain, 0, 255)

    def picture(self, frame):
        """Straight BGRA frame of a loop -> BGR picture."""
        alpha = frame[..., 3:].astype(np.float32) / 255
        k, r = self.k, self.k / 0.74
        cut = np.dstack([frame[..., :3].astype(np.float32) * alpha, alpha * 255])
        cut = cv2.GaussianBlur(cut, (0, 0), 0.36 / k) if k < 1 else cut
        matrix = np.float32([[k, 0, self.w / 2 - STAGE_W / 2 * k], [0, k, self.floor - SOLE * k]])
        cut = np.clip(cv2.warpAffine(cut, matrix, (self.w, self.h), flags=cv2.INTER_LINEAR if k < 1 else cv2.INTER_CUBIC), 0, 255)
        alpha = cut[..., 3] / 255
        near = np.exp(-np.clip(self.floor - self.y, 0, None) / (16 * r)) * (self.y <= self.floor + 3)
        feet = cv2.GaussianBlur((alpha * near).max(0)[None], (0, 0), 7 * r)
        legs = np.minimum(cv2.GaussianBlur(alpha[int(self.floor - 230 * r):].max(0)[None], (0, 0), 40 * r), 1)
        shade = 0.50 * np.exp(-((self.y - self.floor - 1) / (6.5 * r)) ** 2) * feet + 0.26 * np.exp(-((self.y - self.floor - 3) / (17 * r)) ** 2) * legs
        ground = self.empty * (1 - np.clip(shade, 0, 0.62)[..., None] * np.float32([0.80, 0.84, 0.94]))
        return whole(ground * (1 - alpha[..., None]) + cut[..., :3])


def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'bgra', '-'], stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, STAGE_H, STAGE_W, 4)


def film(pictures, cycles, path):
    out = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{WIDE["w"]}x{WIDE["h"]}', '-r', str(FPS), '-i', '-', '-an',
                            '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p',
                            '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', str(path)], stdin=subprocess.PIPE)
    data = [p.tobytes() for p in pictures]
    for _ in range(cycles):
        for picture in data:
            out.stdin.write(picture)
    out.stdin.close()
    assert out.wait() == 0


def save(bgr, path, quality=90):
    path.parent.mkdir(parents=True, exist_ok=True)
    mode = cv2.COLOR_BGRA2RGBA if bgr.shape[2] == 4 else cv2.COLOR_BGR2RGB
    Image.fromarray(cv2.cvtColor(bgr, mode)).save(path, quality=quality, method=6)


def demo_frames(spec, count):
    """Frames of the loop shown in demo mode, 15 per second: 00 the rest position, then every way out."""
    if 'every' in spec:
        return list(range(0, count, spec['every']))
    return [spec['ways'][0][0]] + [first + i for first, length in spec['ways'] for i in spec.get('demo', range(2, length + 1, 2))]


def portraits(keys):
    def crop(name, box, size):
        x0, y0, x1, y1 = box
        source = cv2.imread(str(keys / name), cv2.IMREAD_UNCHANGED).astype(np.float32)
        alpha = source[..., 3:] / 255
        part = cv2.resize(np.dstack([source[..., :3] * alpha, source[..., 3]])[y0:y1, x0:x1], size, interpolation=cv2.INTER_AREA)
        solid = part[..., 3:] / 255
        return whole(np.dstack([np.where(solid > 0.004, part[..., :3] / np.maximum(solid, 1e-3), 0), part[..., 3]]))

    save(crop('front.png', (246, 100, 1046, 900), (256, 256)), COACH / 'coach-avatar.webp', 92)       # the whole head and the collar
    save(crop('front.png', (50, 60, 1239, 1216), (765, 744)), COACH / 'coach-welcome.webp', 90)      # head to chest
    save(crop('b0.png', (444, 284, 804, 1208), (300, 770)), COACH / 'coach-stand.webp', 90)          # head to foot


def main():
    loops, keys = Path(sys.argv[1]), Path(sys.argv[2])
    wide, tall = Studio(**WIDE), Studio(**TALL)
    portraits(keys)
    index_file = OUT / 'moves.json'
    index = json.loads(index_file.read_text('utf-8')) if index_file.exists() else {}
    for slug in sys.argv[3:] or MOVES:
        spec = MOVES[slug]
        frames = read(loops / f'{spec["loop"]}.mkv')
        pictures = [wide.picture(frame) for frame in frames]
        OUT.mkdir(parents=True, exist_ok=True)
        film(pictures, spec['cycles'], OUT / f'{slug}.mp4')
        shown = demo_frames(spec, len(frames))
        for number, frame in enumerate(shown):
            save(pictures[frame], OUT / slug / f'{number:02d}.webp')
        save(tall.picture(frames[spec['key']]), OUT / f'{slug}.webp')
        index[slug] = {'seconds': round(len(frames) * spec['cycles'] / FPS, 3), 'pictures': len(shown)}
        print(slug, index[slug], (OUT / f'{slug}.mp4').stat().st_size // 1024, 'KB film,', sum(p.stat().st_size for p in (OUT / slug).iterdir()) // 1024, 'KB pictures', flush=True)
    index_file.write_text(json.dumps(dict(sorted(index.items())), indent=1) + '\n', 'utf-8', newline='\n')


main()
