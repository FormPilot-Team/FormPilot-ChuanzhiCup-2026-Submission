"""Card pictures for 今日's three cards: one 720x560 painting per game, cut from the game's own art (no buttons, no text).

Run after `node scripts/island/build.mjs`:  python -X utf8 scripts/island/cards.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
TITLES = ROOT / "scripts/island/titles"
ISLAND = ROOT / "public/island"
OUT = ROOT / "public/web-v1/game/cards"
SIZE = (720, 560)


def cut(path: Path, left: int, top: int, width: int) -> Image.Image:
    height = round(width * SIZE[1] / SIZE[0])
    return Image.open(path).convert("RGB").crop((left, top, left + width, top + height)).resize(SIZE, Image.LANCZOS)


def put(card: Image.Image, sprite: Image.Image, centre: tuple[int, int], height: int, angle: float = 0) -> None:
    """A sprite with a soft contact shadow."""
    sprite = sprite.crop(sprite.getbbox())
    sprite = sprite.resize((round(sprite.width * height / sprite.height), height), Image.LANCZOS).rotate(angle, expand=True, resample=Image.BICUBIC)
    x, y = centre[0] - sprite.width // 2, centre[1] - sprite.height // 2
    shadow = Image.new("RGBA", sprite.size, (60, 36, 14, 0))
    shadow.putalpha(sprite.getchannel("A").point(lambda a: a * 90 // 255))
    canvas = Image.new("RGBA", SIZE, (0, 0, 0, 0))
    canvas.paste(shadow, (x + 5, y + 10), shadow)
    canvas = canvas.filter(ImageFilter.GaussianBlur(7))
    canvas.alpha_composite(sprite, (max(0, x), max(0, y)))
    card.paste(canvas, (0, 0), canvas)


def alone(sprite: Image.Image) -> Image.Image:
    """Only the thing in the middle of a sheet cell, without crumbs of its neighbours."""
    mask = sprite.getchannel("A").point(lambda a: 255 if a > 24 else 0)
    ImageDraw.floodfill(mask, (sprite.width // 2, sprite.height // 2), 128)
    keep = mask.point(lambda value: 255 if value == 128 else 0).filter(ImageFilter.MaxFilter(5))
    result = sprite.copy()
    result.putalpha(Image.composite(sprite.getchannel("A"), Image.new("L", sprite.size, 0), keep))
    return result


def color_match() -> Image.Image:
    card = cut(ISLAND / "color-match/src/market.webp", 330, 120, 1010)
    items = Image.open(ISLAND / "color-match/src/items.webp").convert("RGBA")
    cell = items.width // 3
    pick = lambda column, row: alone(items.crop((column * cell, row * cell, (column + 1) * cell, (row + 1) * cell)))
    for (column, row), centre, height, angle in [((0, 0), (140, 356), 190, 8), ((1, 0), (352, 418), 178, -4), ((1, 1), (572, 340), 214, -5)]:
        put(card, pick(column, row), centre, height, angle)
    return card


def wanwu() -> Image.Image:
    card = cut(ISLAND / "wanwu/assets/workshop-bg.png", 330, 330, 1420)
    tools = ISLAND / "wanwu/assets/tools"
    for name, centre, height, angle in [("axe", (150, 160), 200, 12), ("watercolor_paint", (372, 168), 150, -4), ("sewing_machine", (585, 158), 170, 3)]:
        put(card, Image.open(tools / f"{name}.png").convert("RGBA"), centre, height, angle)
    return card


def star_defense() -> Image.Image:
    art = ISLAND / "star-defense/assets"
    card = cut(art / "menu_bg.png", 0, 40, 640)
    sprite = lambda name: Image.open(art / f"{name}.png").convert("RGBA")
    for name, centre, height, angle in [("enemy", (440, 120), 130, 6), ("enemy", (610, 215), 112, -8), ("rock", (560, 372), 92, 0),
                                        ("bullet", (452, 268), 96, 0), ("ship", (450, 432), 190, 0)]:
        put(card, sprite(name), centre, height, angle)
    return card


CARDS = {
    "apple": lambda: cut(TITLES / "apple/bg.webp", 850, 10, 750),
    "boating": lambda: cut(TITLES / "boating/bg.webp", 420, 150, 830),
    "archery": lambda: cut(TITLES / "archery/bg.webp", 190, 90, 830),
    "racing": lambda: cut(TITLES / "racing/bg.webp", 690, 120, 830),
    "english-touch": lambda: cut(ISLAND / "english-touch/src/classroom.webp", 560, 90, 1060),
    "color-match": color_match,
    "lion": lambda: cut(ISLAND / "lion/assets/opening/scene-4.webp", 560, 240, 930),
    "wanwu": wanwu,
    "star-defense": star_defense,
    "rhythm": lambda: cut(ISLAND / "rhythm/art/sea-breeze.png", 20, 10, 780),
}

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, make in CARDS.items():
        make().save(OUT / f"{name}.webp", quality=82, method=6)
        print(name, (OUT / f"{name}.webp").stat().st_size // 1024, "KB")
