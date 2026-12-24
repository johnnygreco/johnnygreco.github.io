#!/usr/bin/env python3
"""Generate the 8-bit cover art used as post and project thumbnails.

Every post in ``docs/writing/`` and every entry in ``data/activity.yml`` and
``data/projects.yml`` that carries a ``cover`` block gets a PNG. A feed or
project entry names the file in its ``image`` field (relative to ``docs/``);
a post's cover defaults to ``assets/covers/<post file name>.png``. Anything
without a ``cover`` block is left alone, so ``image`` can point at a hand-made
file instead.

    cover:
      scene: overworld  # one of SCENES
      seed: 7           # optional; defaults to a hash of the title

Each scene is drawn on a 96x60 pixel canvas from one shared palette, then
scaled up so browsers can resize it smoothly. Run
``uv run python tools/covers.py`` after adding or changing a cover. Output
is deterministic: the same scene and seed always produce the same image.
``--list`` prints the available scenes.

The same run writes five fixed files: ``docs/assets/covers/not-found.png``
(the picture on the 404 page), ``docs/assets/ufo.svg`` (the flying saucer and
its alien in the header, which links home), ``docs/favicon.svg`` (the same
saucer drawn 16 squares wide, the browser-tab icon), ``docs/favicon.ico``
(that icon for browsers that do not take an SVG one), and
``docs/apple-touch-icon.png`` (that icon on a dark tile).
"""

from __future__ import annotations

import argparse
import hashlib
import math
import random
import struct
import sys
import zlib
from collections.abc import Callable
from pathlib import Path

import yaml

from feed import ContentError, load_posts

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SOURCES = {"data/activity.yml": "activity", "data/projects.yml": "projects"}
DEFAULT_COVER = DOCS / "assets/covers/default.png"
NOT_FOUND = DOCS / "assets/covers/not-found.png"
HOME_MARK = DOCS / "assets/ufo.svg"
TAB_ICON = DOCS / "favicon.svg"
TAB_ICON_ICO = DOCS / "favicon.ico"
TOUCH_ICON = DOCS / "apple-touch-icon.png"

W, H = 96, 60  # canvas size in art pixels (16:10)
SCALE = 16  # each art pixel becomes a SCALE x SCALE block in the PNG

# One palette for every cover. Shadows lean toward indigo and highlights toward
# warm yellow, so any subset of these colours sits together.
PALETTE = {
    "void": "#17142c",
    "night": "#272451",
    "dusk": "#463f7d",
    "haze": "#716bad",
    "mist": "#aaa8d8",
    "white": "#f5efe3",
    "wine": "#5c1f4b",
    "crimson": "#a92f53",
    "red": "#e3524b",
    "orange": "#f58b3c",
    "gold": "#fbc44e",
    "cream": "#fdeb9c",
    "rose": "#f27da1",
    "deep": "#12403f",
    "pine": "#1d6b57",
    "green": "#40a45c",
    "lime": "#90d55d",
    "royal": "#20397b",
    "blue": "#2f70d1",
    "sky": "#50b4f0",
    "ice": "#a4e8f3",
    "umber": "#5a3341",
    "brick": "#97574b",
    "tan": "#d19b6b",
    "sand": "#f1d5a5",
}

BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]

Legend = dict[str, str]


class Canvas:
    """A small indexed-colour pixel canvas."""

    def __init__(self, fill: str = "void") -> None:
        self.grid = [[fill] * W for _ in range(H)]

    def px(self, x: int, y: int, colour: str) -> None:
        if 0 <= x < W and 0 <= y < H:
            self.grid[y][x] = colour

    def rect(self, x: int, y: int, w: int, h: int, colour: str) -> None:
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                self.px(xx, yy, colour)

    def hline(self, x: int, y: int, w: int, colour: str) -> None:
        self.rect(x, y, w, 1, colour)

    def vline(self, x: int, y: int, h: int, colour: str) -> None:
        self.rect(x, y, 1, h, colour)

    def frame(self, x: int, y: int, w: int, h: int, colour: str) -> None:
        self.hline(x, y, w, colour)
        self.hline(x, y + h - 1, w, colour)
        self.vline(x, y, h, colour)
        self.vline(x + w - 1, y, h, colour)

    def ellipse(self, cx: float, cy: float, rx: float, ry: float, colour: str) -> None:
        for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
            for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
                if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0:
                    self.px(x, y, colour)

    def disc(self, cx: float, cy: float, r: float, colour: str) -> None:
        self.ellipse(cx, cy, r + 0.35, r + 0.35, colour)

    def line(self, x0: int, y0: int, x1: int, y1: int, colour: str) -> None:
        dx, dy = abs(x1 - x0), -abs(y1 - y0)
        sx, sy = (1 if x0 < x1 else -1), (1 if y0 < y1 else -1)
        err = dx + dy
        while True:
            self.px(x0, y0, colour)
            if x0 == x1 and y0 == y1:
                return
            e2 = 2 * err
            if e2 >= dy:
                err += dy
                x0 += sx
            if e2 <= dx:
                err += dx
                y0 += sy

    def shade(self, x: int, y: int, level: float) -> bool:
        """Ordered dither test: true for `level` (0-1) of all pixels."""
        return BAYER[y % 4][x % 4] < level * 16

    def dither(self, x: int, y: int, w: int, h: int, colour: str, level: float) -> None:
        for yy in range(y, y + h):
            for xx in range(x, x + w):
                if self.shade(xx, yy, level):
                    self.px(xx, yy, colour)

    def sky(self, y0: int, y1: int, colours: list[str], blend: float = 0.5) -> None:
        """Horizontal colour bands with dithered transitions between them."""
        steps = len(colours) - 1
        for y in range(y0, y1):
            t = (y - y0) / max(1, y1 - y0 - 1) * steps
            i = min(int(t), steps - 1)
            f = max(0.0, (t - i - (1 - blend)) / blend)
            for x in range(W):
                self.grid[y][x] = colours[i + 1] if self.shade(x, y, f) else colours[i]

    def stars(self, rng: random.Random, count: int, y_max: int, sparkles: int = 3) -> None:
        for _ in range(count):
            self.px(rng.randrange(W), rng.randrange(y_max), rng.choice(["white", "mist", "mist", "ice", "haze"]))
        for _ in range(sparkles):
            x, y = rng.randrange(4, W - 4), rng.randrange(3, max(4, y_max - 3))
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                self.px(x + dx, y + dy, "mist")
            self.px(x, y, "white")

    def peaks(
        self, rng: random.Random, base: int, colour: str, count: int, low: int, high: int, lit: str | None = None
    ) -> None:
        """A jagged mountain silhouette rising from `base`."""
        tops = [((i + rng.uniform(0.2, 0.8)) * W / count, rng.uniform(low, high)) for i in range(count)]
        for x in range(W):
            height = max(0.0, max(h - abs(x - px) * 0.85 for px, h in tops))
            top = base - int(height)
            self.vline(x, top, H - top, colour)
            if lit and height > 1:
                nearest = max(tops, key=lambda p: p[1] - abs(x - p[0]) * 0.85)
                if x < nearest[0]:
                    self.px(x, top, lit)

    def hills(self, base: int, amp: float, period: float, phase: float, colour: str, top: str | None = None) -> None:
        for x in range(W):
            y = base - round(amp * math.sin(x / period + phase))
            self.vline(x, y, H - y, colour)
            if top:
                self.px(x, y, top)

    def sprite(self, x: int, y: int, rows: list[str], legend: Legend, flip: bool = False) -> None:
        for j, row in enumerate(rows):
            cells = row[::-1] if flip else row
            for i, key in enumerate(cells):
                if key != ".":
                    self.px(x + i, y + j, legend[key])


# --------------------------------------------------------------------------
# Sprites
# --------------------------------------------------------------------------

# The agent: a robot inspector. Its face is a dark screen with two lit eyes,
# framed in metal with a bolt at each ear, under a fedora, and it wears a
# belted trench coat with the collar turned up. h hat, a hat band and tie,
# m/n/w the metal of its head, hands, and feet, v screen, e eyes, g ear bolts
# and belt buckle, b/s coat and its shadow, k lapels and belt, x shirt.
AGENT = [
    "...hhhhh...",
    "..hhhhhhh..",
    "..aaaaaaa..",
    "hhhhhhhhhhh",
    ".gmvvvvvng.",
    ".gmeeveeng.",
    "..meeveen..",
    ".bmvvvvvns.",
    ".bbnmmmnss.",
    "bbbbkakbbss",
    "bb.bbabb.ss",
    "bb.kkgkk.ss",
    "mm.bbbbs.nn",
    "...bbbbs...",
    "..bbbbbss..",
    "...nn.nn...",
]

BIG_AGENT = [
    ".....hhhhh.....",
    "....hhhhhhh....",
    "....aaaaaaa....",
    ".hhhhhhhhhhhhh.",
    "...wmmmmmmmn...",
    "..gmvvvvvvvng..",
    "..gmeevvveeng..",
    "...meevvveen...",
    "..bmvvvvvvvns..",
    ".bbbnmmmmmnsss.",
    ".bbbbkxaxkbsss.",
    ".bbbbbkakbbsss.",
    ".bb.bbbabbb.ss.",
    ".bb.kkkgkkk.ss.",
    ".bb.bbbbbbs.ss.",
    ".mm.bbbbbbs.nn.",
    "....bbbbbbs....",
    "...bbbbbbbss...",
    "....nnn.nnn....",
]

MINI_AGENT = [
    ".hhh.",
    ".aaa.",
    "hhhhh",
    "vevev",
    "bbabs",
    "bbbss",
    ".n.n.",
]

# Coat, its shadow, and the hat that goes with it.
AGENT_COLOURS = {
    "tan": ("tan", "brick", "umber"),
    "sky": ("sky", "blue", "royal"),
    "rose": ("rose", "crimson", "wine"),
    "gold": ("gold", "orange", "umber"),
    "lime": ("lime", "green", "deep"),
    "white": ("white", "mist", "dusk"),
}


def agent_legend(colour: str, accent: str = "red", eye: str = "cream") -> Legend:
    coat, shadow, hat = AGENT_COLOURS[colour]
    return {
        "b": coat, "s": shadow, "h": hat, "k": hat, "a": accent, "v": "void", "e": eye,
        "w": "white", "m": "mist", "n": "haze", "g": "gold", "x": "white",
    }  # fmt: skip


# The site's mascot: a Boston terrier in a space helmet. o outline,
# h/m helmet shell, g glass, k/w fur, e eyes, p ears and tongue, r radio,
# c collar, b/s suit, a suit trim.
ASTRO_TERRIER = [
    "...o........o...",
    "..oko......oko..",
    "..okkooooookko..",
    "..okpkhhhhkpko..",
    ".ohhhhhhhhhhmmo.",
    "ohhgkkkkkkkkgmmo",
    "ohggkkkwwkkkggmo",
    "rhggkekwwkekggmo",
    "rhggkkwwwwkkggmo",
    "ohggkkwnnwkkggmo",
    ".ohgkwwwwwwkgmo.",
    ".ohhggwppwggmmo.",
    "..ohhhhmmmmmmo..",
    "...oooooooooo...",
    "....cccccccc....",
    "..bbbbbbbbbbbs..",
    ".bbbbbaaaabbbss.",
    ".bb.bbbbbbbs.ss.",
    ".bb.bbbbbbbs.ss.",
    ".aa.bbbbbbss.aa.",
    "....bbbs.bbss...",
    "...aaaa..aaaa...",
]

# A smaller one for dark skies, where ears outside the helmet would not show.
SMALL_TERRIER = [
    "...hhhhhh...",
    ".hhkggggkhh.",
    ".hkkggggkkh.",
    "hgkkkkkkkkgh",
    "hgkekwwkekgh",
    "hgkkwwwwkkgh",
    "hgkkwnnwkkgm",
    "hgkwwwwwwkgm",
    ".hggwppwggm.",
    "..hhhmmmmm..",
    "..cccccccc..",
    ".bbbbaabbbs.",
    ".b.bbbbbs.s.",
    ".a.bbbbbs.a.",
    "...bbs.bs...",
    "..aaa..aaa..",
]

TERRIER_LEGEND = {
    "o": "night", "h": "white", "m": "mist", "g": "ice", "k": "void", "w": "white", "n": "void",
    "e": "cream", "p": "rose", "r": "orange", "c": "haze", "b": "white", "s": "mist", "a": "orange",
}  # fmt: skip

# The flying saucer in the header, which links to the homepage, with a
# little green alien at the controls. It is drawn 22 by 12 so that the header
# can show it at exactly two or three screen pixels to each of these.
# o outline (a mid-tone, so that it reads on a light or a dark page),
# w/i/s glass dome, l/k the alien's head and eyes, h/m hull, d underside,
# g lights.
UFO = [
    ".........oooo.........",
    ".......oowiiioo.......",
    "......owilllliso......",
    "......oilkllklso......",
    "......oiillllsso......",
    "....oooooooooooooo....",
    "..oohhhhhhhhhhhhmmoo..",
    "oohhhhhhhhhhhhhhhmmmoo",
    "oddgddgddgddgddgddgddo",
    ".ooddddddddddddddddoo.",
    "...ooooddddddddoooo...",
    ".......oooooooo.......",
]

UFO_LEGEND = {
    "o": "haze", "w": "white", "i": "ice", "s": "sky", "l": "lime", "k": "void",
    "h": "white", "m": "mist", "d": "dusk", "g": "gold",
}  # fmt: skip

# The same saucer as the browser-tab icon. A tab shows an icon 16 pixels
# wide, where the 22-wide saucer above would blur and lose the alien's eyes,
# so this one is drawn 16 wide: the dome and the alien are the same squares,
# and the hull is narrower. The blank rows make it square, as an icon must be.
UFO_ICON = [
    "................",
    "................",
    "......oooo......",
    "....oowiiioo....",
    "...owilllliso...",
    "...oilkllklso...",
    "...oiillllsso...",
    "..oooooooooooo..",
    ".oohhhhhhhhmmoo.",
    "oohhhhhhhhhmmmoo",
    "oddgddgddgddgddo",
    ".ooddddddddddoo.",
    "..oooddddddooo..",
    ".....oooooo.....",
    "................",
    "................",
]

# The inspector's magnifying glass, held out to the left. o rim, w/i glass,
# t handle.
MAGNIFIER = [
    ".ooo...",
    "owiio..",
    "oiiio..",
    "oiiio..",
    ".ooo...",
    "....t..",
    ".....t.",
]

DOCUMENT = [
    "wwww..",
    "wwwws.",
    "wwwwww",
    "whhhhw",
    "wwwwww",
    "whhhww",
    "wwwwww",
    "wwwwww",
]


# A crab, for the Rust port of ArtPop: o shell and claws, r underside, k eyes.
# The scene adds its legs. It is a prop for that one cover, not a third member
# of the cast.
CRAB = [
    "o.o.........o.o",
    "ooo.........ooo",
    ".o...ooooo...o.",
    ".o.ooooooooo.o.",
    "..ookoooookoo..",
    "..ookoooookoo..",
    "..rooooooooor..",
    "...rrrrrrrrr...",
]

CRAB_LEGEND = {"o": "orange", "r": "red", "k": "void"}


# Rubin's open shutters frame the telescope ring. The bands on the right
# are the louvers on the side of the enclosure.
RUBIN_DOME = [
    ".....wwwwwwwhhhhhhhhhhhhwwwwwww..",
    "....wiiiiimvnnnnnnnnnnnwiiiiiimh.",
    "...wiiiiimvndddddddddnwiiiiiimhh.",
    "..wiiiiimvnnnnnnnnnnnwiiiiiimhhd.",
    ".wiiiiimvvvvvvvvvvvvwiiiiiimhhhd.",
    "wiwwwwmvvvvvvvvvvvvwiwwwwwmhhhhd.",
    "wimmmmhvvvvvvvvvvvvwimmmmmhddddhd",
    "wimmmmhvvvssiiissvvwimmmmmhhhhhhd",
    "wimmmmhvvibvvvvvbsbwimmmmmhddddhd",
    "wimmmmhvivvbvvvbvsvwimmmmmhhhhhhd",
    "wimmmmhvsbvvbhhvbbvwimmmmmhddddhd",
    "wimmmmhvbsbvbbbbbsbwimmmmmhhhhhhd",
    "wimmmmhvvbbssissbbvwimmmmmhddddhd",
    "wimmmmhvvvbbvvvbbvvwimmmmmhhhhhhd",
    "wimmmmhvvvvbsssbvvvwimmmmmhddddhd",
    "sbbbbbdvvvvvvvvvvvvbbbbbbbdhhhhd.",
    ".vnnnnnndddddddddddnnnnnnnddddhd.",
    "..hhhhddmmmmmmmmmmhhdhhhhhdhhhhd.",
    "..ddddddmmmmmmmmmmhhddddddddddhd.",
    "..hhhhddmmmmmmmmmmhhdhhhhhdhhhhd.",
    "..ddddddhhhhhhhhhhddddddddddddd..",
    "..nnnnnnnnnnnnnnnnnnnnnnnnnnnnn..",
]

RUBIN_LEGEND = {
    "w": "white", "i": "ice", "m": "mist", "h": "haze", "d": "dusk",
    "n": "night", "v": "void", "s": "sky", "b": "royal",
}  # fmt: skip


GEM = [
    "..w..",
    ".wii.",
    "wiiis",
    ".iss.",
    "..s..",
]

SMALL_GEM = [
    ".w.",
    "wis",
    ".s.",
]

CHEST = [
    ".ttttttt.",
    "tuuuuuuut",
    "tyYyyYyyt",
    "ttttttttt",
    "tbbbybbbt",
    "tbbbybbbt",
    "ttttttttt",
]

TREE = [
    "..pp..",
    ".plpp.",
    "pllppd",
    "pppppd",
    ".pddd.",
    "..uu..",
]

MOUNTAIN = [
    "......",
    "..ww..",
    ".wmhh.",
    ".mmhh.",
    "mmmhhh",
    "mmmhhh",
]

CASTLE = [
    "......yy....",
    "......sy....",
    ".cc...s..cc.",
    "cccc.ww.cccc",
    "wmmw.wm.wmmw",
    "wmmwwwmmwmmw",
    "wmvwwmmmwvmw",
    "wmmwmuummmmw",
    "wmmwmuummmmw",
    "hhhhhuuhhhhh",
]

STAR = [
    "....y....",
    "....y....",
    "...yYy...",
    "yyyYYYyyy",
    ".yYYYYYy.",
    "..yYYYy..",
    "..yYyYy..",
    ".yy...yy.",
    ".y.....y.",
]

# 8x8 inventory icons. Each entry is (rows, legend).
ICONS: list[tuple[list[str], Legend]] = [
    (  # 0 heart
        [".rr..rr.", "rRrrrrrr", "rRrrrrrw", "rrrrrrrw", ".rrrrrw.", "..rrrw..", "...rw...", "........"],
        {"r": "red", "R": "rose", "w": "crimson"},
    ),
    (  # 1 gem
        ["..wiii..", ".wiiiis.", "wiiiisss", "iiiissss", ".iissss.", "..isss..", "...ss...", "........"],
        {"w": "white", "i": "ice", "s": "sky"},
    ),
    (  # 2 key
        [".yyy....", "y...y...", "y...yyyy", "y...y.y.", ".yyy..y.", "........", "........", "........"],
        {"y": "gold"},
    ),
    (  # 3 potion, rose
        ["..tttt..", "...ii...", "...ii...", "..iiii..", ".irrrri.", "irRrrrri", "irrrrrri", ".iiiiii."],
        {"t": "tan", "i": "ice", "r": "rose", "R": "white"},
    ),
    (  # 4 potion, lime
        ["..tttt..", "...ii...", "...ii...", "..iiii..", ".irrrri.", "irRrrrri", "irrrrrri", ".iiiiii."],
        {"t": "tan", "i": "ice", "r": "lime", "R": "white"},
    ),
    (  # 5 star
        ["...yy...", "...yy...", "yyyYYyyy", ".yYYYYy.", "..yYYy..", ".yyYYyy.", ".yy..yy.", "........"],
        {"y": "gold", "Y": "cream"},
    ),
    (  # 6 coin
        ["..yyyy..", ".yYYyyo.", "yYyyoyyo", "yYyoyyyo", "yYyoyyyo", "yYyyoyyo", ".yyyyoo.", "..oooo.."],
        {"y": "gold", "Y": "cream", "o": "orange"},
    ),
    (  # 7 scroll (text)
        [".ssssss.", "tsssssst", ".suuuus.", ".ssssss.", ".suuus..", ".ssssss.", "tsssssst", ".ssssss."],
        {"s": "sand", "t": "tan", "u": "brick"},
    ),
    (  # 8 picture (image)
        ["wwwwwwww", "wbbbbyyw", "wbbbbyyw", "wbbgbbbw", "wbgggbbw", "wgggggbw", "wgggggGw", "wwwwwwww"],
        {"w": "white", "b": "sky", "y": "gold", "g": "green", "G": "lime"},
    ),
    (  # 9 note (audio)
        ["...rrrrr", "...rrrrr", "...r...r", "...r...r", "...r...r", ".rrr.rrr", "rrrr.rrr", ".rr...r."],
        {"r": "rose"},
    ),
    (  # 10 bolt
        ["....yyy.", "...yyy..", "..yyy...", ".yyyyyy.", "...yyy..", "..yyy...", ".yy.....", ".y......"],
        {"y": "gold"},
    ),
    (  # 11 leaf
        [".....ggl", "...gglll", "..gglllg", ".gglllgg", ".glllgg.", "ggllgg..", "ugggg...", "u......."],
        {"g": "green", "l": "lime", "u": "umber"},
    ),
    (  # 12 shield
        ["bbbbbbbb", "bssbbssb", "bsssssbb", "bswwssbb", "bsswssbb", ".bssssb.", "..bssb..", "...bb..."],
        {"b": "blue", "s": "sky", "w": "white"},
    ),
    (  # 13 sword
        ["......ww", ".....wmw", "....wmw.", "...wmw..", "t.wmw...", ".twm....", ".ttt....", "t..t...."],
        {"w": "white", "m": "mist", "t": "tan"},
    ),
    (  # 14 orb
        ["..hhhh..", ".hmmhhd.", "hmwmhhdd", "hmmhhhdd", "hhhhhddd", "hhhhdddd", ".hddddd.", "..dddd.."],
        {"h": "haze", "m": "mist", "w": "white", "d": "dusk"},
    ),
    (  # 15 chip
        [".g.g.g..", "pppppppy", "plllllp.", "plpppply", "plpllpp.", "plllllpy", "ppppppp.", ".g.g.g.."],
        {"p": "pine", "l": "lime", "g": "gold", "y": "gold"},
    ),
    (  # 16 disk
        ["bbbbbbb.", "bwwwwsbb", "bwwwwsbb", "bbbbbbbb", "bmmmmmmb", "bmwwwwmb", "bmwwwwmb", "bbbbbbbb"],
        {"b": "blue", "w": "white", "s": "royal", "m": "mist"},
    ),
    (  # 17 moon
        ["..cccc..", ".cccs...", "cccs....", "cccs....", "cccs....", "ccccs..c", ".cccccc.", "..cccc.."],
        {"c": "cream", "s": "gold"},
    ),
    (  # 18 cherries
        [".....gg.", "....g.g.", "...g..g.", "..g...g.", ".rr..rr.", "rRrrrRrr", "rrrrrrrr", ".rr..rr."],
        {"g": "green", "r": "red", "R": "rose"},
    ),
    (  # 19 flower
        ["..rr.rr.", ".rrrrrrr", ".rryyrr.", ".rryyrr.", "..rrrr..", "...gg...", ".gggg...", "...gg..."],
        {"r": "rose", "y": "gold", "g": "green"},
    ),
    (  # 20 die
        [".wwwwww.", "wwwwwwwm", "wvwwvwwm", "wwwwwwwm", "wwwvwwwm", "wwwwwwwm", "wvwwvwwm", ".mmmmmm."],
        {"w": "white", "m": "mist", "v": "void"},
    ),
    (  # 21 flame
        ["...o....", "..oo.o..", ".oooooo.", ".oyyooo.", "ooyyyoo.", "oyycyyo.", ".oyccyo.", "..oooo.."],
        {"o": "orange", "y": "gold", "c": "cream"},
    ),
    (  # 22 drop
        ["...ss...", "...ss...", "..siis..", ".siiiss.", ".swiisb.", ".siissb.", ".ssssbb.", "..bbbb.."],
        {"s": "sky", "i": "ice", "w": "white", "b": "blue"},
    ),
    (  # 23 crown
        ["........", "y..y..y.", "yy.y.yy.", "yyyyyyy.", "yryyyby.", "yyyyyyy.", "ooooooo.", "........"],
        {"y": "gold", "o": "orange", "r": "red", "b": "blue"},
    ),
]


# --------------------------------------------------------------------------
# Scenes. Each one paints a complete 96x60 picture.
# --------------------------------------------------------------------------


def ground(c: Canvas, y: int, top: str = "green", body: str = "pine", under: str = "deep") -> None:
    c.rect(0, y, W, H - y, under)
    c.hline(0, y, W, top)
    c.hline(0, y + 1, W, body)
    c.dither(0, y + 2, W, 2, body, 0.5)


def bubble(c: Canvas, x: int, y: int, mark: str = "red", glyph: str = "!") -> None:
    """A speech bubble holding "!" or "?", its tail at the bottom left."""
    c.rect(x + 1, y, 5, 9, "white")
    c.rect(x, y + 1, 7, 7, "white")
    c.px(x + 1, y + 9, "white")
    if glyph == "?":
        c.hline(x + 2, y + 2, 3, mark)
        c.px(x + 4, y + 3, mark)
        c.px(x + 3, y + 4, mark)
    else:
        c.vline(x + 3, y + 2, 3, mark)
    c.px(x + 3, y + 6, mark)


def glass_dome(c: Canvas, cx: int, gy: int, r: int, fill: float) -> None:
    for dy in range(-r, 1):
        for dx in range(-r, r + 1):
            d = dx * dx + dy * dy
            if d > r * r + r:
                continue
            if d > (r - 1) * (r - 1) + (r - 1):
                c.px(cx + dx, gy + dy, "ice")
            elif c.shade(cx + dx, gy + dy, fill):
                c.px(cx + dx, gy + dy, "royal")


def party(c: Canvas, rng: random.Random) -> None:
    """A team of agents outside their dome at dusk."""
    c.sky(0, 50, ["void", "night", "dusk", "haze", "rose", "orange", "gold"])
    c.stars(rng, 46, 22)
    c.disc(77, 13, 6, "cream")
    for x, y in ((75, 10), (79, 14), (74, 15), (78, 11)):
        c.px(x, y, "sand")
    c.peaks(rng, 50, "wine", 5, 10, 21, lit="crimson")
    c.hills(46, 3, 11, rng.uniform(0, 6), "night", "dusk")
    gy = 52
    ground(c, gy)
    for x in range(3, W, 7):  # tufts
        c.px(x + rng.randrange(4), gy + 4 + rng.randrange(3), "pine")

    cx, r = 72, 12
    glass_dome(c, cx, gy, r, 1.0)
    c.dither(cx - r + 2, gy - r + 3, 2 * r - 4, r - 3, "blue", 0.25)
    for x, y in ((cx - 7, gy - 8), (cx - 6, gy - 9), (cx - 8, gy - 6), (cx - 5, gy - 10)):
        c.px(x, y, "white")
    c.vline(cx, gy - r - 5, 5, "mist")
    c.px(cx, gy - r - 6, "red")
    c.rect(cx - 3, gy - 7, 7, 7, "gold")  # the open hatch
    c.rect(cx - 2, gy - 6, 5, 6, "cream")
    c.hline(cx - 3, gy - 8, 7, "ice")
    for i in range(4):
        c.dither(cx - 4 - i, gy + i, 9 + 2 * i, 1, "gold", 0.75 - i * 0.15)

    for i, colour in enumerate(["sky", "rose", "gold", "lime"]):
        c.sprite(3 + i * 13, gy - len(AGENT), AGENT, agent_legend(colour))


def dungeon(c: Canvas, rng: random.Random) -> None:
    """A walled room whose treasure is trailing out through the door."""
    for _ in range(70):
        c.px(rng.randrange(W), rng.randrange(H), "night")
    x0, y0, x1, y1 = 10, 7, 62, 53
    door = 30  # centre row of the doorway in the right wall

    for y in range(y0, y1):
        for x in range(x0, x1):
            tile = ((x - x0) // 6 + (y - y0) // 6) % 2
            c.px(x, y, "dusk" if tile else "night")

    def brick(x: int, y: int) -> str:
        row = (y - y0) // 3
        if (y - y0) % 3 == 2 or (x + (3 if row % 2 else 0)) % 6 == 5:
            return "umber"
        return "brick"

    for y in range(y0, y1):
        for x in range(x0, x1):
            if y < y0 + 8 or y >= y1 - 4 or x < x0 + 4 or x >= x1 - 4:
                c.px(x, y, brick(x, y))
    c.hline(x0, y0, x1 - x0, "tan")
    c.hline(x0 + 4, y0 + 8, x1 - x0 - 8, "void")  # shadow under the back wall
    c.rect(x1 - 4, door - 4, 4, 9, "dusk")
    c.hline(x1 - 4, door - 5, 4, "tan")

    for tx in (22, 48):  # torches
        c.dither(tx - 4, y0 + 1, 9, 7, "tan", 0.25)
        c.vline(tx, y0 + 5, 3, "umber")
        c.rect(tx - 1, y0 + 2, 3, 3, "orange")
        c.px(tx, y0 + 3, "cream")
        c.px(tx, y0 + 1, "gold")

    c.sprite(17, door - 5, CHEST, {"t": "tan", "u": "umber", "y": "gold", "Y": "cream", "b": "brick"})
    cool = {"w": "white", "i": "ice", "s": "sky"}
    warm = {"w": "cream", "i": "gold", "s": "orange"}
    x, n = 29, 0
    while x < W - 3:
        drift = 0 if x < x1 else rng.randint(-2, 2) + (x - x1) // 9 * rng.choice([-1, 1])
        big = n % 3 == 0
        c.sprite(x, door - (2 if big else 1) + drift, GEM if big else SMALL_GEM, warm if n % 2 else cool)
        x += 7 if big else 5
        n += 1

    c.sprite(34, y1 - 4 - len(AGENT), AGENT, agent_legend("tan"))
    bubble(c, 46, door + 4)


def inventory(c: Canvas, rng: random.Random) -> None:
    """An item screen: one slot per kind of thing."""
    c.rect(0, 0, W, H, "night")
    c.dither(0, 0, W, H, "void", 0.5)
    c.rect(3, 3, W - 6, H - 6, "void")
    c.frame(3, 3, W - 6, H - 6, "haze")
    for x, y in ((3, 3), (W - 4, 3), (3, H - 4), (W - 4, H - 4)):
        c.px(x, y, "night")
    cols, rows, size, gap = 7, 4, 10, 2
    ox = (W - (cols * size + (cols - 1) * gap)) // 2
    oy = (H - (rows * size + (rows - 1) * gap)) // 2
    icons = rng.sample(ICONS, len(ICONS))
    empty = set(rng.sample(range(cols * rows), 4))
    chosen = rng.choice([i for i in range(cols * rows) if i not in empty])
    k = 0
    for row in range(rows):
        for col in range(cols):
            index = row * cols + col
            x, y = ox + col * (size + gap), oy + row * (size + gap)
            c.rect(x, y, size, size, "dusk" if index == chosen else "night")
            c.hline(x, y + size - 1, size, "void")
            c.vline(x + size - 1, y, size, "void")
            if index == chosen:
                c.frame(x - 1, y - 1, size + 2, size + 2, "gold")
                for dx in range(3, size - 3):
                    c.px(x + dx, y - 1, "void")
                    c.px(x + dx, y + size, "void")
                    c.px(x - 1, y + dx, "void")
                    c.px(x + size, y + dx, "void")
            if index in empty:
                continue
            art, legend = icons[k % len(icons)]
            k += 1
            c.sprite(x + 1, y + 1, art, legend)


def tower(c: Canvas, rng: random.Random) -> None:
    """A tower of bright floors resting on a guarded foundation."""
    c.sky(0, 54, ["blue", "sky", "ice"], blend=0.6)
    for cx, cy, w in ((14, 12, 13), (80, 21, 15), (72, 6, 9), (6, 31, 8)):
        c.rect(cx - w // 2, cy, w, 3, "white")
        c.rect(cx - w // 2 + 2, cy - 2, w - 5, 2, "white")
        c.rect(cx - w // 2 + 1, cy + 3, w - 3, 1, "ice")
    ground(c, 54, "lime", "green", "pine")

    options = [("gold", "orange", "cream"), ("rose", "crimson", "white"), ("lime", "green", "cream"), ("orange", "red", "cream")]
    floors = rng.sample(options, 3)
    left, right, base, storey = 30, 66, 45, 8
    fx, fw = left - 5, right - left + 10  # foundation: stone blocks and a shield
    for y in range(base, 54):
        for x in range(fx, fx + fw):
            row = (y - base) // 5
            mortar = (y - base) % 5 == 4 or (x - fx + (4 if row % 2 else 0)) % 8 == 7
            c.px(x, y, "haze" if mortar else "mist")
    c.hline(fx, base, fw, "white")
    shield = ["bbbbbbb", "bsssssb", "bsswssb", "bswwwsb", "bsswssb", ".bsssb.", "..bbb.."]
    c.sprite(W // 2 - 3, base + 2, shield, {"b": "royal", "s": "blue", "w": "cream"})

    for i, (body, shadow, light) in enumerate(floors):
        inset = i * 2
        x, w, top = left + inset, right - left - 2 * inset, base - storey * (i + 1)
        c.rect(x, top, w, storey, body)
        c.hline(x, top, w, light)
        c.hline(x, top + storey - 1, w, shadow)
        c.vline(x + w - 1, top, storey, shadow)
        for k in range(3):
            wx = x + 4 + k * ((w - 11) // 2)
            c.rect(wx, top + 2, 3, 4, "void")
            c.px(wx + 1, top + 3, "cream")
            c.px(wx + 1, top + 4, "gold")
    top = base - 3 * storey
    x, w = left + 4, right - left - 8
    for k in range(0, w, 4):  # battlements
        c.rect(x + k, top - 3, 2, 3, "mist")
        c.px(x + k, top - 3, "white")
    c.sprite(W // 2 - 9, top - 3 - len(AGENT), AGENT, agent_legend("tan"))
    c.vline(right - 9, top - 14, 11, "umber")
    c.rect(right - 8, top - 14, 6, 4, "red")
    c.rect(right - 8, top - 12, 6, 1, "crimson")


def overworld(c: Canvas, rng: random.Random) -> None:
    """A map with a road to the castle and a small party walking it."""
    rows = [
        "^^^..TT......TT.",
        "^^..TTT..C...TTT",
        "^...TT........T.",
        "..T......p......",
        ".TT..ppppp..~~~~",
        ".....p.....~~~~~",
        "~~...p..TT.~~~~~",
        "~~~.pp.TTT..~~~~",
        "~~~~p...TT...~~~",
        "~~~.p...........",
    ]
    flipped = rng.random() < 0.5
    if flipped:
        rows = [row[::-1] for row in rows]
    size = 6

    def at(col: int, row: int) -> str:
        return rows[row][col] if 0 <= row < len(rows) and 0 <= col < len(rows[0]) else "."

    for row, line in enumerate(rows):
        for col, tile in enumerate(line):
            x, y = col * size, row * size
            if tile == "~":
                c.rect(x, y, size, size, "blue")
                for yy in (1, 4):
                    c.hline(x + (1 if (col + yy) % 2 else 3), y + yy, 2, "sky")
                continue
            c.rect(x, y, size, size, "green")
            for _ in range(2):
                c.hline(x + rng.randrange(size - 1), y + rng.randrange(size), 2, "lime")
            if tile == "p":
                c.rect(x, y, size, size, "tan")
                for _ in range(3):
                    c.px(x + rng.randrange(size), y + rng.randrange(size), "sand")
                c.px(x + rng.randrange(size), y + rng.randrange(size), "brick")
    for row, line in enumerate(rows):  # shoreline foam where water meets land
        for col, tile in enumerate(line):
            if tile != "~":
                continue
            x, y = col * size, row * size
            if at(col, row - 1) != "~":
                c.hline(x, y, size, "ice")
            if at(col - 1, row) != "~":
                c.vline(x, y, size, "ice")
            if at(col + 1, row) != "~":
                c.vline(x + size - 1, y, size, "ice")
            if at(col, row + 1) != "~":
                c.hline(x, y + size - 1, size, "sky")
    for row, line in enumerate(rows):
        for col, tile in enumerate(line):
            x, y = col * size, row * size
            if tile == "T":
                c.sprite(x, y, TREE, {"p": "pine", "l": "lime", "d": "deep", "u": "umber"})
            elif tile == "^":
                c.sprite(x, y, MOUNTAIN, {"w": "white", "m": "mist", "h": "haze"})
            elif tile == "C":
                legend = {"y": "gold", "s": "umber", "c": "crimson", "w": "white", "m": "mist", "v": "void", "u": "umber", "h": "haze"}
                c.sprite(x - 3, y + 2, CASTLE, legend, flip=flipped)

    road = [col for col, tile in enumerate(rows[4]) if tile == "p"]
    walkers = road[::-2] if not flipped else road[::2]  # every other tile, the leader nearest the castle
    for col, colour in zip(walkers, ["gold", "rose", "sky"]):
        c.sprite(col * size, 5 * size - 1 - len(MINI_AGENT), MINI_AGENT, agent_legend(colour), flip=flipped)


def cartridge(c: Canvas, rng: random.Random) -> None:
    """A cartridge dropping into a console, with more waiting on the shelf."""
    c.rect(0, 0, W, H, "night")
    for r, level in ((31, 0.25), (24, 0.5), (17, 0.75)):
        for y in range(H):
            for x in range(W):
                if (x - 48) ** 2 + ((y - 26) * 1.25) ** 2 <= r * r and c.shade(x, y, level):
                    c.px(x, y, "dusk")
    c.rect(0, 54, W, 6, "void")
    c.hline(0, 54, W, "dusk")

    def cart(x: int, y: int, body: str, shadow: str, icon: int, w: int = 12, h: int = 16, grips: int = 2) -> None:
        c.rect(x, y, w, h, body)
        c.vline(x + w - 1, y, h, shadow)
        c.hline(x, y + h - 1, w, shadow)
        for k in range(grips):  # grip ridges
            c.hline(x + 2, y + 2 + k * 2, w - 4, shadow)
        label = 2 + grips * 2
        c.rect(x + 1, y + label, w - 3, h - label - 2, "cream")
        art, legend = ICONS[icon]
        c.sprite(x + (w - 9) // 2, y + label + (h - label - 10) // 2, art, legend)

    picks = rng.sample([0, 1, 5, 10, 11, 17, 21, 22], 5)
    shelf = [(2, "sky", "blue"), (16, "lime", "green"), (68, "rose", "crimson"), (82, "gold", "orange")]
    for (x, body, shadow), icon in zip(shelf, picks):
        cart(x, 38, body, shadow, icon)

    c.rect(31, 43, 34, 11, "white")  # the console
    c.hline(32, 43, 32, "cream")
    c.rect(31, 50, 34, 4, "mist")
    c.rect(38, 43, 20, 3, "void")
    c.rect(34, 47, 3, 2, "red")
    c.rect(58, 47, 2, 2, "haze")
    c.rect(61, 47, 2, 2, "haze")

    cart(40, 13, "orange", "red", picks[4], w=16, h=21, grips=3)
    c.rect(42, 34, 12, 2, "gold")  # contacts
    for y in (38, 40):  # chevrons pointing at the slot
        c.hline(45, y, 6, "cream")
        c.hline(46, y + 1, 4, "cream")
    for x in (36, 59):  # motion lines
        c.vline(x, 16, 3, "mist")
        c.vline(x, 22, 6, "mist")


def levelup(c: Canvas, rng: random.Random) -> None:
    """An agent holding up a new star, with skills gathered around it."""
    cx, cy = 48, 31
    for y in range(H):
        for x in range(W):
            angle = math.atan2(y - cy + 0.5, x - cx + 0.5)
            ray = int((angle + math.pi) / (math.tau / 20)) % 2
            c.px(x, y, "crimson" if ray else "wine")
    for r, colour, level in ((23, "red", 0.5), (17, "orange", 0.75), (12, "gold", 1.0)):
        for y in range(H):
            for x in range(W):
                if (x - cx) ** 2 + (y - cy) ** 2 <= r * r and c.shade(x, y, level):
                    c.px(x, y, colour)

    c.rect(36, 50, 24, 3, "mist")
    c.hline(36, 50, 24, "white")
    c.rect(38, 53, 20, 7, "haze")
    c.dither(38, 53, 20, 7, "dusk", 0.5)
    c.sprite(41, 50 - len(BIG_AGENT), BIG_AGENT, agent_legend("sky"))
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        c.sprite(44 + dx, 20 + dy, STAR, {"y": "red", "Y": "red"})
    c.sprite(44, 20, STAR, {"y": "cream", "Y": "white"})
    for x, y in ((40, 23), (56, 21), (58, 28), (38, 29)):
        c.px(x, y, "white")

    spots = [(10, 9), (76, 9), (6, 34), (80, 34)]
    for (x, y), icon in zip(spots, rng.sample([2, 7, 10, 12, 13, 15, 16], 4)):
        c.rect(x - 1, y, 12, 10, "void")
        c.rect(x, y - 1, 10, 12, "void")
        c.frame(x, y, 10, 10, "cream")
        art, legend = ICONS[icon]
        c.sprite(x + 1, y + 1, art, legend)


def dome(c: Canvas, rng: random.Random) -> None:
    """An agent at work inside a glass dome under the stars."""
    c.sky(0, 50, ["void", "night", "dusk", "haze"], blend=0.55)
    c.stars(rng, 60, 30, sparkles=4)
    c.disc(15, 12, 5, "rose")  # a ringed planet
    c.dither(10, 12, 11, 6, "crimson", 0.5)
    c.hline(7, 12, 17, "cream")
    ground(c, 50, "haze", "dusk", "night")
    for x in (8, 20, 82, 90):
        c.rect(x, 52, 4, 2, "dusk")
        c.hline(x, 52, 4, "haze")

    cx, gy, r = 48, 50, 24
    glass_dome(c, cx, gy, r, 0.75)
    for x, y in ((33, 34), (34, 32), (35, 31), (36, 29), (38, 28), (32, 37)):
        c.px(x, y, "white")
    c.vline(cx, gy - r - 6, 6, "mist")
    c.rect(cx - 1, gy - r - 8, 3, 2, "red")

    c.rect(51, 41, 16, 2, "tan")  # desk
    c.vline(52, 43, 7, "brick")
    c.vline(65, 43, 7, "brick")
    c.rect(54, 31, 11, 8, "void")  # monitor
    c.frame(54, 31, 11, 8, "mist")
    for i, w in enumerate((5, 3, 6)):
        c.hline(56, 33 + i * 2 - (1 if i > 1 else 0), w, "lime")
    c.rect(59, 39, 2, 2, "mist")
    c.sprite(33, gy - len(BIG_AGENT), BIG_AGENT, agent_legend("gold"))
    c.rect(27, 46, 3, 4, "brick")  # plant
    c.rect(26, 42, 5, 4, "green")
    c.px(28, 41, "lime")
    c.px(26, 43, "lime")

    c.rect(71, 42, 2, 8, "gold")  # open hatch
    for i in range(5):
        c.dither(72 + i, 50 + i, 8 + i, 1, "gold", 0.75 - i * 0.12)


def galaxy(c: Canvas, rng: random.Random) -> None:
    """A resolved galaxy over an observatory on a hill."""
    cx, cy, tilt = 54, 23, math.radians(-18)
    ramp = ["void", "night", "dusk", "haze", "rose", "cream", "white"]
    for y in range(H):
        for x in range(W):
            dx, dy = x - cx, y - cy
            u = dx * math.cos(tilt) + dy * math.sin(tilt)
            v = (-dx * math.sin(tilt) + dy * math.cos(tilt)) * 2.6
            rho = math.hypot(u, v) / 46
            arms = 0.5 + 0.5 * math.cos(2 * (math.atan2(v, u) - 3.2 * math.log(rho + 0.08)))
            glow = math.exp(-rho * 2.5) * (0.45 + 0.95 * arms) + math.exp(-rho * 11) * 1.4
            level = min(len(ramp) - 1.001, glow * 5.4)
            i = int(level)
            c.px(x, y, ramp[i + 1] if c.shade(x, y, level - i) else ramp[i])
    for _ in range(110):
        c.px(rng.randrange(W), rng.randrange(46), rng.choice(["white", "mist", "mist", "ice", "gold", "rose", "sky"]))
    for _ in range(5):
        x, y = rng.randrange(5, W - 5), rng.randrange(4, 40)
        colour = rng.choice(["ice", "cream", "white"])
        for d in (1, 2):
            for dx, dy in ((d, 0), (-d, 0), (0, d), (0, -d)):
                c.px(x + dx, y + dy, colour if d == 1 else "haze")
        c.px(x, y, "white")

    c.hills(52, 4, 15, rng.uniform(0, 6), "night", "dusk")
    c.dither(0, 56, W, 4, "void", 0.5)
    ox, oy = 12, 40  # observatory
    c.rect(ox, oy + 6, 15, 9, "haze")
    c.vline(ox + 14, oy + 6, 9, "dusk")
    c.rect(ox + 6, oy + 10, 3, 5, "void")
    for dy in range(-7, 1):
        for dx in range(-7, 8):
            if dx * dx + dy * dy <= 54:
                c.px(ox + 7 + dx, oy + 6 + dy, "mist" if dx < 3 else "haze")
    c.rect(ox + 8, oy - 1, 2, 6, "void")
    c.hline(ox, oy + 6, 15, "white")
    c.sprite(32, 37, SMALL_TERRIER, TERRIER_LEGEND)


def lighthouse(c: Canvas, rng: random.Random) -> None:
    """A lighthouse sweeping its beam over boats at night."""
    c.sky(0, 40, ["void", "night", "dusk", "wine"], blend=0.5)
    c.stars(rng, 46, 26)
    c.disc(87, 7, 4, "cream")
    c.disc(85, 6, 3, "void")
    lx, ly = 20, 15  # lamp
    for x in range(lx, W):
        d = x - lx
        level = 1.0 if d < 10 else 0.75 if d < 26 else 0.5 if d < 46 else 0.25 if d < 66 else 0.0
        for y in range(0, 40):
            if abs(y - (ly + d * 0.11)) <= 1.5 + d * 0.13 and c.shade(x, y, level):
                c.px(x, y, "cream" if d < 10 else "gold")
    for x in range(0, lx):
        d = lx - x
        for y in range(0, 40):
            if abs(y - (ly + d * 0.11)) <= 1.5 + d * 0.13 and c.shade(x, y, 0.5 if d < 12 else 0.25):
                c.px(x, y, "gold")

    for y in range(40, H):  # sea
        for x in range(W):
            c.px(x, y, "night" if y >= 46 and c.shade(x, y, (y - 46) / 20) else "royal")
    for y in range(41, H, 3):
        for x in range(rng.randrange(8), W, 9):
            c.hline(x, y, rng.randint(2, 4), "blue")
    for y in range(41, 58, 2):  # moonlight on the water
        w = 7 - (y - 41) // 3
        if w > 0:
            c.hline(84 - w // 2 + rng.randint(-1, 1), y, w, "cream")

    for x in range(2, 40):  # rock
        height = int(9 - abs(x - 20) * 0.42 + 1.5 * math.sin(x * 0.9))
        if height > 0:
            c.vline(x, 47 - height, height + 13, "umber")
            c.px(x, 47 - height, "brick")
    c.dither(2, 47, 38, 13, "void", 0.25)

    for y in range(20, 40):  # tower, widening toward its base
        half = 3 + (y - 20) // 7
        stripe = ((y - 20) // 5) % 2
        c.hline(lx - half, y, 2 * half + 1, "red" if stripe else "white")
        c.px(lx + half, y, "crimson" if stripe else "mist")
    c.hline(lx - 5, 19, 11, "mist")
    c.rect(lx - 3, 13, 7, 6, "mist")
    c.rect(lx - 2, 14, 5, 4, "cream")
    c.rect(lx - 4, 11, 9, 2, "crimson")
    c.rect(lx - 2, 9, 5, 2, "crimson")
    c.px(lx, 8, "red")
    c.rect(lx - 1, 34, 3, 5, "umber")

    for bx, by, sail in ((58, 44, "rose"), (76, 50, "ice"), (44, 54, "gold")):
        c.hline(bx, by, 7, "tan")
        c.hline(bx + 1, by + 1, 5, "brick")
        c.vline(bx + 3, by - 6, 6, "white")
        for i in range(4):
            c.hline(bx + 4, by - 5 + i, i + 1, sail)
        c.px(bx + 3, by - 7, "red")


def factory(c: Canvas, rng: random.Random) -> None:
    """A machine turning out shapes onto a conveyor for inspection."""
    c.rect(0, 0, W, H, "night")
    for row, y in enumerate(range(0, 46, 12)):  # wall tiles
        c.hline(0, y, W, "dusk")
        for x in range(6 if row % 2 else 0, W, 12):
            c.vline(x, y, 12, "dusk")
    c.rect(0, 2, W, 3, "haze")  # ceiling pipe
    c.hline(0, 2, W, "mist")
    for x in (44, 72):
        c.rect(x, 1, 2, 5, "mist")

    c.rect(0, 52, W, 8, "void")
    for x in range(-4, W, 8):  # hazard stripe
        for i in range(4):
            c.hline(x + i, 58 - i, 3, "gold")
    c.rect(26, 45, W - 26, 3, "haze")  # belt
    c.hline(26, 45, W - 26, "mist")
    for x in range(28, W, 5):
        c.px(x, 46, "dusk")
    for x in range(32, W, 12):
        c.disc(x, 50, 2, "mist")
        c.px(x, 50, "void")

    c.rect(4, 14, 24, 38, "pine")  # machine
    c.vline(27, 14, 38, "deep")
    c.hline(4, 14, 24, "green")
    c.rect(4, 45, 24, 7, "deep")
    for x, y in ((6, 17), (25, 17), (6, 42), (25, 42)):
        c.px(x, y, "lime")
    for i in range(5):  # hopper
        c.hline(9 - i, 13 - i, 14 + 2 * i, "white" if i == 4 else "mist")
    c.disc(13, 26, 5, "white")  # gauge
    c.disc(13, 26, 4, "cream")
    c.line(13, 26, 16, 23, "red")
    c.px(13, 26, "void")
    for i, colour in enumerate(["red", "gold", "lime"]):
        c.rect(21, 21 + i * 4, 3, 2, colour)
    c.rect(8, 35, 14, 5, "void")
    for i, w in enumerate((9, 6)):
        c.hline(10, 36 + i * 2, w, "lime")
    c.rect(28, 35, 6, 7, "mist")  # chute
    c.rect(30, 37, 4, 5, "void")

    def cube(x: int, top: str, front: str, side: str) -> None:
        c.rect(x, 38, 7, 7, front)
        c.hline(x, 38, 7, top)
        c.vline(x + 6, 39, 6, side)

    def ball(x: int, top: str, front: str, side: str) -> None:
        c.disc(x + 3, 41, 3, front)
        c.px(x + 2, 39, top)
        c.px(x + 1, 40, top)
        c.px(x + 5, 43, side)
        c.px(x + 4, 44, side)

    def wedge(x: int, top: str, front: str, side: str) -> None:
        for i in range(7):
            half = (i + 1) // 2
            c.hline(x + 3 - half, 38 + i, 2 * half + 1, front)
            c.px(x + 3 + half, 38 + i, side)
        c.px(x + 3, 38, top)

    shapes = [cube, ball, wedge]
    options = [
        ("cream", "gold", "orange"),
        ("white", "rose", "crimson"),
        ("ice", "sky", "blue"),
        ("cream", "lime", "green"),
        ("gold", "orange", "red"),
    ]
    for i, (top, front, side) in enumerate(rng.sample(options, 4)):
        shapes[i % 3](37 + i * 11, top, front, side)

    c.sprite(84, 45 - len(AGENT), AGENT, agent_legend("tan"), flip=True)
    c.sprite(77, 34, MAGNIFIER, {"o": "gold", "w": "white", "i": "ice", "t": "tan"})
    c.rect(72, 21, 9, 9, "white")  # a tick of approval
    for x, y in ((72, 21), (80, 21), (72, 29), (80, 29)):
        c.px(x, y, "night")
    c.px(81, 30, "white")
    for x, y in ((74, 25), (75, 26), (76, 27), (77, 26), (78, 25), (79, 24)):
        c.px(x, y, "green")
        c.px(x, y - 1, "green")


def keys(c: Canvas, rng: random.Random) -> None:
    """Notes falling toward a keyboard."""
    top, pitch, count = 46, 6, 16
    for y in range(5, top, 10):  # beat lines
        c.hline(0, y, W, "night")
    ramps = [("ice", "sky", "blue"), ("white", "rose", "crimson"), ("cream", "gold", "orange"), ("cream", "lime", "green")]
    lit: dict[int, str] = {}
    used: set[tuple[int, int]] = set()
    for _ in range(80):
        key = rng.randrange(count)
        length = rng.choice([4, 5, 6, 8, 10, 14])
        y = rng.randrange(-6, top - length + 1)
        if any((key, yy) in used for yy in range(y - 6, y + length + 6)):
            continue
        if any((k, yy) in used for k in (key - 1, key + 1) for yy in range(y - 1, y + length + 1)):
            continue
        used.update((key, yy) for yy in range(y, y + length))
        light, colour, shadow = ramps[(key * 3 + key // 4) % len(ramps)]
        x = key * pitch
        c.dither(x, y - 5, 5, 5, "night", 0.5)  # motion trail
        c.rect(x, y, 5, length, colour)
        c.vline(x + 4, y, length, shadow)
        c.hline(x, y + length - 1, 5, light)
        if y + length >= top - 1:
            lit[key] = colour
    c.hline(0, top - 1, W, "dusk")
    for key in range(count):
        x = key * pitch
        c.rect(x, top, 5, H - top, lit.get(key, "white"))
        c.rect(x, H - 2, 5, 2, "mist" if key not in lit else "void")
        if key in lit:
            for dx, dy in ((2, -3), (0, -2), (4, -2), (-1, -1), (5, -1)):
                c.px(x + dx, top - 1 + dy, "white")
    for key in range(count):  # black keys sit between whites, skipping E-F and B-C
        if key % 7 in (2, 6):
            continue
        c.rect(key * pitch + 4, top, 3, 8, "void")
        c.px(key * pitch + 5, top + 6, "dusk")


def signal(c: Canvas, rng: random.Random) -> None:
    """Two sealed rooms on shared ground, and a pulse train running under them."""
    for _ in range(46):
        c.px(rng.randrange(W), rng.randrange(40), "night")
    floor, base = 41, 54  # the rooms' floor line, and the baseline of the pulses

    def room(x0: int, x1: int) -> None:
        for y in range(8, floor):
            for x in range(x0, x1):
                edge = y < 14 or x < x0 + 3 or x >= x1 - 3
                if edge:
                    row = (y - 8) // 3
                    mortar = (y - 8) % 3 == 2 or (x + (3 if row % 2 else 0)) % 6 == 5
                    c.px(x, y, "umber" if mortar else "brick")
                else:
                    c.px(x, y, "dusk" if ((x - x0) // 6 + (y - 8) // 6) % 2 else "night")
        c.hline(x0, 8, x1 - x0, "tan")
        c.hline(x0 + 3, 14, x1 - x0 - 6, "void")  # shadow under the back wall
        tx = (x0 + x1) // 2  # a torch on the back wall
        c.dither(tx - 4, 9, 9, 5, "tan", 0.25)
        c.rect(tx - 1, 10, 3, 3, "orange")
        c.px(tx, 11, "cream")
        c.px(tx, 9, "gold")

    room(5, 43)
    room(53, 91)
    for i in range(5):  # nothing passes between the rooms
        c.px(46 + i, 22 + i, "red")
        c.px(50 - i, 22 + i, "red")

    c.rect(0, floor, W, H - floor, "deep")
    c.hline(0, floor, W, "green")
    c.hline(0, floor + 1, W, "pine")
    c.dither(0, floor + 2, W, 2, "pine", 0.5)

    c.vline(35, floor, base - floor, "gold")  # the sender's line into the ground
    c.vline(59, floor, base - floor, "gold")  # and the receiver's probe
    c.hline(4, base, W - 8, "orange")
    x = 9
    while x < W - 12:  # each pulse is one character: its height is the code
        h = rng.choice([3, 4, 5, 6, 7, 8])
        c.rect(x, base - h, 5, h, "gold")
        c.hline(x, base - h, 5, "cream")
        c.vline(x + 4, base - h + 1, h - 1, "orange")
        x += 8

    doc = {"w": "white", "h": "haze", "s": "mist"}
    c.sprite(13, floor - len(AGENT), AGENT, agent_legend("rose"))
    c.sprite(26, floor - 8, DOCUMENT, doc)
    c.rect(34, floor - 5, 4, 5, "tan")  # the sender's switch
    c.vline(35, floor - 8, 3, "mist")
    c.px(35, floor - 9, "red")

    c.sprite(74, floor - len(AGENT), AGENT, agent_legend("sky"), flip=True)
    c.sprite(64, floor - 8, DOCUMENT, doc)
    c.vline(59, floor - 6, 6, "gold")
    c.rect(58, floor - 8, 3, 2, "ice")
    for dx, dy in ((0, -3), (-2, -1), (2, -1)):
        c.px(67 + dx, floor - 9 + dy, "cream")


def telescope(c: Canvas, rng: random.Random) -> None:
    """A crab riding a space telescope, pointed at a star cluster over a blue planet."""
    # The craft goes on a layer of its own, so that stars can keep clear of it.
    craft = Canvas(fill="")
    x0, y0, length, thick = 6, 34, 36, 9

    def top(x: int) -> int:
        """The tube's upper edge, which climbs one pixel for every four across."""
        return y0 - (x - x0) // 4

    for above in (True, False):  # solar panels, one each side of the tube
        for x in range(12, 23):
            ya = top(x) - 9 if above else top(x) + thick + 1
            for y in range(ya, ya + 8):
                edge = x in (12, 22) or y in (ya, ya + 7)
                line = (x - 12) % 5 == 0 or (y - ya) % 4 == 0
                craft.px(x, y, "royal" if edge else "sky" if line else "blue")
        craft.vline(17, top(17) - 2 if above else top(17) + thick, 2, "haze")
    kx, ky = 24, top(31) - 1 - len(CRAB)  # the crab, its legs reaching down to the sloping tube
    craft.sprite(kx, ky, CRAB, CRAB_LEGEND)
    for x in range(kx + 2, kx + 13, 2):
        craft.vline(x, ky + len(CRAB), top(x) - ky - len(CRAB), "red")
    for x in range(x0, x0 + length):
        for j in range(thick):
            if x in (x0 + 5, x0 + 18):
                colour = "dusk"  # joints
            elif x < x0 + 5:
                colour = "cream" if j == 0 else "orange" if j >= thick - 2 else "gold"  # foil
            else:
                colour = "white" if j < 2 else "haze" if j >= thick - 2 else "mist"
            craft.px(x, top(x) + j, colour)
    xe = x0 + length  # the open end, and its door
    t = top(xe)
    craft.vline(xe, t, thick, "haze")
    craft.rect(xe, t + 1, 2, thick - 2, "void")
    craft.vline(xe + 2, t + 2, thick - 4, "haze")
    craft.px(xe + 1, t, "mist")
    craft.px(xe + 1, t + thick - 1, "haze")
    craft.line(xe + 1, t - 1, xe + 5, t - 5, "mist")
    craft.line(xe + 2, t - 1, xe + 6, t - 5, "haze")

    def clear(x: int, y: int) -> bool:
        """True when nothing of the craft is within two pixels."""
        rows, cols = range(max(0, y - 2), min(H, y + 3)), range(max(0, x - 2), min(W, x + 3))
        return not any(craft.grid[j][i] for j in rows for i in cols)

    cx, cy = 68, 23  # the cluster: a soft glow, then its stars one at a time
    ramp = ["void", "night", "dusk", "haze", "sand", "cream", "white"]
    for y in range(H):
        for x in range(W):
            d = math.hypot(x - cx, y - cy)
            level = min(len(ramp) - 1.001, 6.4 / (1 + (d / 5.5) ** 2) ** 0.85 + 0.3 * math.exp(-d / 30))
            i = int(level)
            c.px(x, y, ramp[i + 1] if c.shade(x, y, level - i) else ramp[i])
    for _ in range(40):
        x, y, colour = rng.randrange(W), rng.randrange(44), rng.choice(["white", "mist", "mist", "ice", "haze"])
        if clear(x, y):
            c.px(x, y, colour)
    halo = ["gold", "gold", "gold", "cream", "cream", "white", "white", "orange", "sand", "sky", "ice"]
    for _ in range(300):
        r, angle = 26 * rng.random() ** 1.6, rng.uniform(0, math.tau)
        x, y = round(cx + r * math.cos(angle)), round(cy + r * math.sin(angle))
        colour = rng.choice(halo if r > 4 else ["white", "cream", "cream", "gold"])
        if clear(x, y):
            c.px(x, y, colour)
    for x, y, colour in ((89, 47, "ice"), (36, 8, "cream"), (11, 13, "ice")):
        for d in (1, 2):
            for dx, dy in ((d, 0), (-d, 0), (0, d), (0, -d)):
                c.px(x + dx, y + dy, colour if d == 1 else "haze")
        c.px(x, y, "white")

    px, py, pr = 32, 142, 91.6  # the planet below
    for y in range(48, H):
        for x in range(W):
            depth = pr - math.hypot(x - px, y - py)
            if depth < 0:
                continue
            if depth < 1:
                colour = "ice"
            elif depth < 2.2:
                colour = "sky"
            else:
                colour = "blue" if depth < 5 and c.shade(x, y, 0.75 - depth * 0.12) else "royal"
            c.px(x, y, colour)
    for x, y, w in ((12, 56, 9), (38, 55, 7), (56, 58, 8), (25, 59, 6)):
        c.hline(x, y, w, "blue")
        c.hline(x + 1, y - 1, w - 3, "sky")

    for y, row in enumerate(craft.grid):
        for x, colour in enumerate(row):
            if colour:
                c.px(x, y, colour)


def rubin(c: Canvas, rng: random.Random) -> None:
    """Rubin on Cerro Pachón, with the dome open under a globular cluster."""
    c.sky(0, 19, ["void", "night"], blend=0.75)
    c.sky(19, 36, ["night", "dusk", "haze", "rose", "orange"], blend=1)
    c.stars(rng, 62, 25, sparkles=0)
    core = ["cream", "gold", "white"]
    halo = ["ice", "white", "gold", "mist", "haze"]
    for _ in range(235):
        r, angle = 12 * rng.random() ** 1.8, rng.uniform(0, math.tau)
        x, y = round(25 + r * math.cos(angle)), round(13 + r * math.sin(angle))
        c.px(x, y, rng.choice(core if r < 3 else halo))
    for x, y, light in ((7, 18, "ice"), (41, 5, "cream"), (87, 14, "ice")):
        c.hline(x - 2, y, 5, "haze")
        c.vline(x, y - 2, 5, "haze")
        c.hline(x - 1, y, 3, light)
        c.vline(x, y - 1, 3, light)
        c.px(x, y, "white")

    c.peaks(rng, 42, "dusk", 10, 6, 11, lit="sand")
    c.peaks(rng, 48, "night", 8, 6, 11, lit="haze")

    c.sprite(50, 10, RUBIN_DOME, RUBIN_LEGEND)

    # Cylindrical base and the lift between the dome and the service building.
    c.rect(53, 32, 27, 13, "mist")
    c.rect(53, 32, 6, 12, "white")
    c.rect(71, 32, 7, 12, "haze")
    c.rect(78, 32, 2, 12, "dusk")
    c.hline(53, 33, 27, "dusk")
    c.rect(42, 30, 15, 8, "mist")
    c.rect(42, 30, 4, 8, "white")
    c.hline(43, 29, 11, "white")
    c.hline(46, 30, 11, "haze")

    # Three overlapping tiers with deep shadows under their projecting eaves.
    c.rect(12, 44, 48, 11, "night")
    for x in range(20, 54):
        c.vline(x, 44, min(x - 15, 11, 57 - x), "haze")
    for tier, (left, right) in enumerate(((24, 66), (16, 63), (13, 59))):
        for dy in range(5):
            edge = left - (2 * dy if tier == 0 else dy)
            for x in range(edge, right + 1):
                y = 34 + tier * 5 + dy + (66 - x) // 18
                colour = "mist" if dy < 4 else "dusk"
                if x < edge + 4:
                    colour = "white" if dy < 4 else "haze"
                if dy == 0 and tier == 0:
                    colour = "white"
                c.px(x, y, colour)
    for x in (17, 20, 23):
        c.hline(x, 52, 2, "gold")
    c.rect(32, 52, 4, 3, "night")

    # A broken rocky ridge in front of the lower floors.
    for x in range(W):
        y = round(55 - min(14, max(0, (x - 39) * 0.43)) + max(0, (x - 83) * 0.6))
        y += rng.choice([0, 0, 0, -1, 1])
        c.vline(x, y, H - y, "void")
        c.vline(x, y, rng.randrange(2, 6), "night")
        c.px(x, y, rng.choice(["haze", "dusk", "dusk", "brick"]))
        for _ in range(2):
            c.px(x, y + rng.randrange(2, 9), rng.choice(["dusk", "night", "void"]))


def nightsky(c: Canvas, rng: random.Random) -> None:
    """The fallback cover: the astronaut terrier on a quiet hill under a crescent moon."""
    c.sky(0, 48, ["void", "night", "dusk", "haze"], blend=0.5)
    c.stars(rng, 60, 30, sparkles=4)
    c.disc(70, 15, 7, "cream")
    c.disc(67, 13, 6, "night")
    c.peaks(rng, 48, "dusk", 4, 8, 16, lit="haze")
    c.hills(47, 3, 13, rng.uniform(0, 6), "night", "dusk")
    ground(c, 51, "pine", "deep", "void")
    c.sprite(14, 29, ASTRO_TERRIER, TERRIER_LEGEND)


def adrift(c: Canvas, rng: random.Random) -> None:
    """The not-found page: the terrier adrift, after a page that has floated off."""
    c.stars(rng, 55, 48, sparkles=4)
    # A ringed planet, far off. The ring passes behind it, then in front.
    px, py = 15, 15

    def ring(front: bool) -> None:
        for dx in range(-12, 13):
            dy = 2.6 * math.sqrt(1 - (dx / 12.5) ** 2)
            c.px(px + dx, py + round(dx * 0.12 + (dy if front else -dy)), "cream" if front else "gold")

    ring(front=False)
    c.disc(px, py, 6, "orange")
    for y in range(py - 7, py + 8):
        for x in range(px - 7, px + 8):
            if (x - px) ** 2 + (y - py) ** 2 <= 43 and (x - px) - (y - py) < -2 and c.shade(x, y, 0.55):
                c.px(x, y, "crimson")
    ring(front=True)
    # The moon's horizon along the bottom.
    for x in range(W):
        top = 51 + round(((x - 58) / 30) ** 2)
        c.vline(x, top, H - top, "dusk")
        c.px(x, top, "mist")
        c.px(x, top + 1, "haze")
    c.dither(0, 56, W, 4, "night", 0.5)
    for x, y, w in ((22, 57, 5), (47, 55, 6), (72, 56, 4)):
        c.hline(x, y, w, "night")
        c.hline(x + 1, y + 1, w - 1, "haze")
    # The page, drifting away, and the dotted line of where it went.
    c.rect(52, 6, 36, 26, "void")
    for x, y in ((62, 26), (66, 23), (70, 20), (73, 17)):
        c.hline(x, y, 2, "haze")
    c.sprite(77, 8, DOCUMENT, {"w": "white", "s": "mist", "h": "haze"})
    c.px(86, 6, "mist")
    c.px(89, 12, "white")
    c.sprite(34, 24, ASTRO_TERRIER, TERRIER_LEGEND)
    bubble(c, 52, 13, "crimson", "?")


SCENES: dict[str, Callable[[Canvas, random.Random], None]] = {
    "party": party,
    "dungeon": dungeon,
    "inventory": inventory,
    "tower": tower,
    "overworld": overworld,
    "cartridge": cartridge,
    "levelup": levelup,
    "dome": dome,
    "galaxy": galaxy,
    "lighthouse": lighthouse,
    "factory": factory,
    "keys": keys,
    "signal": signal,
    "telescope": telescope,
    "rubin": rubin,
    "nightsky": nightsky,
    "adrift": adrift,
}


# --------------------------------------------------------------------------
# PNG output and the command line
# --------------------------------------------------------------------------


def png_chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def encode_png(grid: list[list[str]], scale: int = SCALE) -> bytes:
    """Encode a grid of colour names as an indexed PNG, each cell `scale` pixels square."""
    width = len(grid[0])
    names = sorted({name for row in grid for name in row})
    index = {name: i for i, name in enumerate(names)}
    palette = b"".join(bytes.fromhex(PALETTE[name][1:]) for name in names)
    bit_depth = 1 if len(names) <= 2 else 2 if len(names) <= 4 else 4 if len(names) <= 16 else 8
    ppb = 8 // bit_depth
    row_bytes = (width * scale + ppb - 1) // ppb
    # Repeated scanlines within each scale-tall block match the row above, so
    # PNG Up filter (type 2) encodes them as all zeros.
    repeat = (b"\x02" + b"\x00" * row_bytes) * (scale - 1)
    raw = bytearray()
    for row in grid:
        if bit_depth == 8:
            packed = b"".join(bytes([index[name]]) * scale for name in row)
        else:
            packed = bytearray(row_bytes)
            for i, val in enumerate(index[name] for name in row for _ in range(scale)):
                packed[i // ppb] |= val << (8 - bit_depth * ((i % ppb) + 1))
        raw += b"\x00" + packed + repeat

    header = struct.pack(">IIBBBBB", width * scale, len(grid) * scale, bit_depth, 3, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", header)
        + png_chunk(b"PLTE", palette)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + png_chunk(b"IEND", b"")
    )


def render(scene: str, seed: int) -> bytes:
    canvas = Canvas()
    SCENES[scene](canvas, random.Random(seed))
    return encode_png(canvas.grid)


def pixel_svg(rows: list[str], legend: Legend) -> str:
    """A sprite as SVG, one path per colour: the header's saucer and the tab icon."""
    assert len({len(row) for row in rows}) == 1, "every row of a sprite must be the same width"
    runs: dict[str, list[str]] = {}
    for y, row in enumerate(rows):
        x = 0
        while x < len(row):
            if row[x] == ".":
                x += 1
                continue
            colour, start = PALETTE[legend[row[x]]], x
            while x < len(row) and row[x] != "." and PALETTE[legend[row[x]]] == colour:
                x += 1
            runs.setdefault(colour, []).append(f"M{start} {y}h{x - start}v1h-{x - start}z")
    paths = "".join(f'\n  <path d="{"".join(d)}" fill="{colour}"/>' for colour, d in runs.items())
    size = f"{len(rows[0])} {len(rows)}"
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size}" shape-rendering="crispEdges">{paths}\n</svg>\n'


def sprite_png(rows: list[str], legend: Legend, scale: int) -> bytes:
    """A sprite as a PNG with a clear background, each square `scale` pixels wide."""
    clear = b"\x00\x00\x00\x00"
    raw = bytearray()
    for row in rows:
        cells = (clear if key == "." else bytes.fromhex(PALETTE[legend[key]][1:]) + b"\xff" for key in row)
        raw += (b"\x00" + b"".join(cell * scale for cell in cells)) * scale
    header = struct.pack(">IIBBBBB", len(rows[0]) * scale, len(rows) * scale, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", header)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + png_chunk(b"IEND", b"")
    )


def tab_icon_ico() -> bytes:
    """The tab icon at 16, 32, and 48 pixels in one .ico, for browsers that do not take an SVG icon."""
    images = [(size, sprite_png(UFO_ICON, UFO_LEGEND, size // len(UFO_ICON))) for size in (16, 32, 48)]
    offset = 6 + 16 * len(images)
    entries = b""
    for size, data in images:
        entries += struct.pack("<BBBBHHII", size, size, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    return struct.pack("<HHH", 0, 1, len(images)) + entries + b"".join(data for _, data in images)


def touch_icon() -> bytes:
    """The tab icon on a dark tile, 180px square, for a phone's home screen."""
    margin = 2
    side = len(UFO_ICON[0]) + 2 * margin
    grid = [["void"] * side for _ in range(side)]
    for y, row in enumerate(UFO_ICON):
        for x, key in enumerate(row):
            if key != ".":
                grid[y + margin][x + margin] = UFO_LEGEND[key]
    return encode_png(grid, scale=180 // side)


def default_seed(label: str) -> int:
    return int(hashlib.sha256(label.encode()).hexdigest()[:8], 16)


def job(source: str, label: str, spec: dict, image: str | None) -> tuple[Path, str, int]:
    if not image:
        sys.exit(f"{source}: '{label}' has a cover block but no image path")
    scene = spec.get("scene")
    if scene not in SCENES:
        sys.exit(f"{source}: '{label}' uses unknown scene '{scene}'. Try: {', '.join(SCENES)}")
    target = (DOCS / image).resolve()
    if not target.is_relative_to(DOCS) or target.suffix != ".png":
        sys.exit(f"{source}: '{label}' must point image at a .png under docs/")
    return target, scene, int(spec.get("seed", default_seed(label)))


def planned() -> list[tuple[Path, str, int]]:
    jobs = []
    try:
        posts = load_posts()
    except ContentError as error:
        sys.exit(str(error))
    for post in posts:
        if post["cover"]:
            jobs.append(job(post["path"], post["title"], post["cover"], post.get("image")))
    for source, key in SOURCES.items():
        data = yaml.safe_load((ROOT / source).read_text(encoding="utf-8")) or {}
        for entry in data.get(key, []):
            if entry.get("cover"):
                label = entry.get("title") or entry.get("name") or ""
                jobs.append(job(source, label, entry["cover"], entry.get("image")))
    return jobs


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--list", action="store_true", help="print the available scenes, then exit")
    args = parser.parse_args()
    if args.list:
        print("scenes:", ", ".join(SCENES))
        return

    jobs = planned()
    jobs.append((DEFAULT_COVER, "nightsky", 3))
    jobs.append((NOT_FOUND, "adrift", 3))
    for target, scene, seed in jobs:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(render(scene, seed))
        print(f"{target.relative_to(ROOT)}  ({scene}, seed {seed})")
    HOME_MARK.write_text(pixel_svg(UFO, UFO_LEGEND))
    print(f"{HOME_MARK.relative_to(ROOT)}  (the saucer in the header)")
    TAB_ICON.write_text(pixel_svg(UFO_ICON, UFO_LEGEND))
    print(f"{TAB_ICON.relative_to(ROOT)}  (the saucer as the browser-tab icon)")
    TAB_ICON_ICO.write_bytes(tab_icon_ico())
    print(f"{TAB_ICON_ICO.relative_to(ROOT)}  (the same, for browsers that do not take an SVG icon)")
    TOUCH_ICON.write_bytes(touch_icon())
    print(f"{TOUCH_ICON.relative_to(ROOT)}  (the saucer as a home-screen icon)")


if __name__ == "__main__":
    main()
